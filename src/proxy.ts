/**
 * Local OpenAI-compatible proxy that translates requests to Cursor's gRPC protocol.
 *
 * Accepts POST /v1/chat/completions in OpenAI format, translates to Cursor's
 * protobuf/HTTP2 Connect protocol, and streams back OpenAI-format SSE.
 *
 * Tool calling uses Cursor's native MCP tool protocol:
 * - OpenAI tool defs → McpToolDefinition in RequestContext
 * - Cursor toolCallStarted/Delta/Completed → OpenAI tool_calls SSE chunks
 * - mcpArgs exec → pause stream, return tool_calls to caller
 * - Follow-up request with tool results → resume bridge with mcpResult
 *
 * HTTP/2 transport is delegated to a Node child process (h2-bridge.mjs)
 * because Bun's node:http2 module is broken.
 */
import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import {
  AgentClientMessageSchema,
  AgentServerMessageSchema,
  ExecClientMessageSchema,
  McpErrorSchema,
  McpResultSchema,
  McpSuccessSchema,
  McpTextContentSchema,
  McpToolResultContentItemSchema,
  type McpToolDefinition,
} from "./proto/index.js";
import { createHash } from "node:crypto";

import { BRIDGE_RESPONSE_TIMEOUT_MS, CONNECT_END_STREAM_FLAG, SSE_HEADERS } from "./constants.js";
import { frameConnectMessage, type StreamState } from "./streaming.js";
import {
  type spawnBridge,
  startBridge,
  bridgeRegistry,
  type ActiveBridge,
} from "./bridge-manager.js";
import { processServerMessage, type PendingExec } from "./tool-executor.js";
import {
  textContent,
  parseMessages,
  buildMcpToolDefinitions,
  buildCursorRequest,
  type ToolResultInfo,
  type CursorRequestPayload,
} from "./request-transformer.js";
interface OpenAIToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

/** A single element in an OpenAI multi-part content array. */
interface ContentPart {
  type: string;
  text?: string;
}

interface OpenAIMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null | ContentPart[];
  tool_call_id?: string;
  tool_calls?: OpenAIToolCall[];
}

interface OpenAIToolDef {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

interface ChatCompletionRequest {
  model: string;
  messages: OpenAIMessage[];
  stream?: boolean;
  temperature?: number;
  max_tokens?: number;
  tools?: OpenAIToolDef[];
  tool_choice?: unknown;
}

export function handleChatCompletion(
  body: ChatCompletionRequest,
  accessToken: string
): Response | Promise<Response> {
  const { systemPrompt, userText, turns, toolResults } = parseMessages(body.messages);
  const modelId = body.model;
  const tools = body.tools ?? [];

  if (!userText && toolResults.length === 0) {
    return new Response(
      JSON.stringify({
        error: {
          message: "No user message found",
          type: "invalid_request_error",
        },
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  // Check for an active bridge waiting for tool results
  const bridgeKey = deriveBridgeKey(modelId, body.messages);
  const activeBridge = bridgeRegistry.get(bridgeKey);

  if (activeBridge && toolResults.length > 0) {
    bridgeRegistry.delete(bridgeKey);

    if (activeBridge.bridge.alive) {
      // Resume the live bridge with tool results
      return handleToolResultResume(activeBridge, toolResults, modelId, bridgeKey);
    }

    // Bridge died (timeout, server disconnect, etc.).
    // Clean up and fall through to start a fresh bridge.
    clearInterval(activeBridge.heartbeatTimer);
    activeBridge.bridge.end();
  }

  // Clean up stale bridge if present
  if (activeBridge && bridgeRegistry.has(bridgeKey)) {
    clearInterval(activeBridge.heartbeatTimer);
    activeBridge.bridge.end();
    bridgeRegistry.delete(bridgeKey);
  }

  // Build the request. When tool results are present but the bridge died,
  // we must still include the last user text so Cursor has context.
  const mcpTools = buildMcpToolDefinitions(tools);
  const effectiveUserText =
    userText || (toolResults.length > 0 ? toolResults.map((r) => r.content).join("\n") : "");
  const payload = buildCursorRequest(modelId, systemPrompt, effectiveUserText, turns);
  payload.mcpTools = mcpTools;

  if (body.stream === false) {
    return handleNonStreamingResponse(payload, accessToken, modelId);
  }
  return handleStreamingResponse(payload, accessToken, modelId, bridgeKey);
}

function parseConnectEndStream(data: Uint8Array): Error | null {
  try {
    const payload = JSON.parse(new TextDecoder().decode(data));
    const error = payload?.error;
    if (error) {
      const code = error.code ?? "unknown";
      const message = error.message ?? "Unknown error";
      return new Error(`Connect error ${code}: ${message}`);
    }
    return null;
  } catch {
    return new Error("Failed to parse Connect end stream");
  }
}

/**
 * Create a stateful parser for Connect protocol frames.
 * Handles buffering partial data across chunks.
 */
function createConnectFrameParser(
  onMessage: (bytes: Uint8Array) => void,
  onEndStream: (bytes: Uint8Array) => void
): (incoming: Buffer) => void {
  let pending = Buffer.alloc(0);
  return (incoming: Buffer) => {
    pending = Buffer.concat([pending, incoming]);
    while (pending.length >= 5) {
      const flags = pending[0]!;
      const msgLen = pending.readUInt32BE(1);
      if (pending.length < 5 + msgLen) break;
      const messageBytes = pending.subarray(5, 5 + msgLen);
      pending = pending.subarray(5 + msgLen);
      if (flags & CONNECT_END_STREAM_FLAG) {
        onEndStream(messageBytes);
      } else {
        onMessage(messageBytes);
      }
    }
  };
}

/** Derive a stable key to associate a bridge with a conversation. */
function deriveBridgeKey(modelId: string, messages: OpenAIMessage[]): string {
  // Stable key from model + first user message text.
  const firstUserMsg = messages.find((m) => m.role === "user");
  const firstUserText = firstUserMsg ? textContent(firstUserMsg.content) : "";
  return createHash("sha256")
    .update(`${modelId}:${firstUserText.slice(0, 200)}`)
    .digest("hex")
    .slice(0, 16);
}

/** Create an SSE streaming Response that reads from a live bridge. */
function createBridgeStreamResponse(
  bridge: ReturnType<typeof spawnBridge>,
  heartbeatTimer: NodeJS.Timeout,
  blobStore: Map<string, Uint8Array>,
  mcpTools: McpToolDefinition[],
  modelId: string,
  bridgeKey: string
): Response {
  const completionId = `chatcmpl-${crypto.randomUUID().replace(/-/g, "").slice(0, 28)}`;
  const created = Math.floor(Date.now() / 1000);

  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      let closed = false;
      const sendSSE = (data: object) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      };
      const sendDone = () => {
        if (closed) return;
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      };
      const closeController = () => {
        if (closed) return;
        closed = true;
        controller.close();
      };

      const makeChunk = (delta: Record<string, unknown>, finishReason: string | null = null) => ({
        id: completionId,
        object: "chat.completion.chunk",
        created,
        model: modelId,
        choices: [{ index: 0, delta, finish_reason: finishReason }],
      });

      const state: StreamState = {
        thinkingActive: false,
        toolCallIndex: 0,
        pendingExecs: [],
      };

      let mcpExecReceived = false;

      const processChunk = createConnectFrameParser(
        (messageBytes) => {
          try {
            const serverMessage = fromBinary(AgentServerMessageSchema, messageBytes);
            processServerMessage(
              serverMessage,
              blobStore,
              mcpTools,
              (data) => bridge.write(data),
              (text: string, isThinking?: boolean) => {
                if (isThinking) {
                  if (!state.thinkingActive) {
                    state.thinkingActive = true;
                    sendSSE(makeChunk({ role: "assistant", content: "<think>" }));
                  }
                  sendSSE(makeChunk({ content: text }));
                } else {
                  if (state.thinkingActive) {
                    state.thinkingActive = false;
                    sendSSE(makeChunk({ content: "</think>" }));
                  }
                  sendSSE(makeChunk({ content: text }));
                }
              },
              (exec: PendingExec) => {
                state.pendingExecs.push(exec);
                mcpExecReceived = true;

                if (state.thinkingActive) {
                  sendSSE(makeChunk({ content: "</think>" }));
                  state.thinkingActive = false;
                }

                const toolCallIndex = state.toolCallIndex++;
                sendSSE(
                  makeChunk({
                    tool_calls: [
                      {
                        index: toolCallIndex,
                        id: exec.toolCallId,
                        type: "function",
                        function: {
                          name: exec.toolName,
                          arguments: exec.decodedArgs,
                        },
                      },
                    ],
                  })
                );

                // Keep the bridge alive for tool result continuation.
                bridgeRegistry.set(bridgeKey, {
                  bridge,
                  heartbeatTimer,
                  blobStore,
                  mcpTools,
                  pendingExecs: state.pendingExecs,
                });

                sendSSE(makeChunk({}, "tool_calls"));
                sendDone();
                closeController();
              }
            );
          } catch {
            // Skip unparseable messages
          }
        },
        (endStreamBytes) => {
          const endError = parseConnectEndStream(endStreamBytes);
          if (endError) {
            sendSSE(makeChunk({ content: `\n[Error: ${endError.message}]` }));
          }
        }
      );

      bridge.onData(processChunk);

      bridge.onClose((code) => {
        clearInterval(heartbeatTimer);
        if (!mcpExecReceived) {
          if (state.thinkingActive) {
            sendSSE(makeChunk({ content: "</think>" }));
          }
          sendSSE(makeChunk({}, "stop"));
          sendDone();
          closeController();
        } else if (code !== 0) {
          // Bridge died while tool calls are pending (timeout, crash, etc.).
          // Close the SSE stream so the client doesn't hang forever.
          sendSSE(makeChunk({ content: "\n[Error: bridge connection lost]" }));
          sendSSE(makeChunk({}, "stop"));
          sendDone();
          closeController();
          // Remove stale entry so the next request doesn't try to resume it.
          bridgeRegistry.delete(bridgeKey);
        }
      });
    },
    cancel() {
      clearInterval(heartbeatTimer);
      bridge.end();
      bridgeRegistry.delete(bridgeKey);
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
}

function handleStreamingResponse(
  payload: CursorRequestPayload,
  accessToken: string,
  modelId: string,
  bridgeKey: string
): Response {
  const { bridge, heartbeatTimer } = startBridge(accessToken, payload.requestBytes);
  return createBridgeStreamResponse(
    bridge,
    heartbeatTimer,
    payload.blobStore,
    payload.mcpTools,
    modelId,
    bridgeKey
  );
}

/** Resume a paused bridge by sending MCP results and continuing to stream. */
function handleToolResultResume(
  active: ActiveBridge,
  toolResults: ToolResultInfo[],
  modelId: string,
  bridgeKey: string
): Response {
  const { bridge, heartbeatTimer, blobStore, mcpTools, pendingExecs } = active;

  // Send mcpResult for each pending exec that has a matching tool result
  for (const exec of pendingExecs) {
    const result = toolResults.find((r) => r.toolCallId === exec.toolCallId);
    const mcpResult = result
      ? create(McpResultSchema, {
          result: {
            case: "success",
            value: create(McpSuccessSchema, {
              content: [
                create(McpToolResultContentItemSchema, {
                  content: {
                    case: "text",
                    value: create(McpTextContentSchema, { text: result.content }),
                  },
                }),
              ],
              isError: false,
            }),
          },
        })
      : create(McpResultSchema, {
          result: {
            case: "error",
            value: create(McpErrorSchema, { error: "Tool result not provided" }),
          },
        });

    const execClientMessage = create(ExecClientMessageSchema, {
      id: exec.execMsgId,
      execId: exec.execId,
      message: {
        case: "mcpResult" as any,
        value: mcpResult as any,
      },
    });

    const clientMessage = create(AgentClientMessageSchema, {
      message: { case: "execClientMessage", value: execClientMessage },
    });

    bridge.write(frameConnectMessage(toBinary(AgentClientMessageSchema, clientMessage)));
  }

  return createBridgeStreamResponse(
    bridge,
    heartbeatTimer,
    blobStore,
    mcpTools,
    modelId,
    bridgeKey
  );
}

async function handleNonStreamingResponse(
  payload: CursorRequestPayload,
  accessToken: string,
  modelId: string
): Promise<Response> {
  const completionId = `chatcmpl-${crypto.randomUUID().replace(/-/g, "").slice(0, 28)}`;
  const created = Math.floor(Date.now() / 1000);
  const fullText = await collectFullResponse(payload, accessToken);

  return new Response(
    JSON.stringify({
      id: completionId,
      object: "chat.completion",
      created,
      model: modelId,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: fullText },
          finish_reason: "stop",
        },
      ],
      usage: {
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
      },
    }),
    { headers: { "Content-Type": "application/json" } }
  );
}

async function collectFullResponse(
  payload: CursorRequestPayload,
  accessToken: string
): Promise<string> {
  let fullText = "";

  const { bridge, heartbeatTimer } = startBridge(accessToken, payload.requestBytes);

  const _state: StreamState = {
    thinkingActive: false,
    toolCallIndex: 0,
    pendingExecs: [],
  };

  bridge.onData(
    createConnectFrameParser(
      (messageBytes) => {
        try {
          const serverMessage = fromBinary(AgentServerMessageSchema, messageBytes);
          processServerMessage(
            serverMessage,
            payload.blobStore,
            payload.mcpTools,
            (data) => bridge.write(data),
            (text) => {
              fullText += text;
            },
            () => {}
          );
        } catch {
          // Skip
        }
      },
      () => {}
    )
  );

  // Race bridge close against a global timeout to prevent hangs.
  const timeoutMs = BRIDGE_RESPONSE_TIMEOUT_MS;
  const bridgeClose = new Promise<string>((resolve) => {
    bridge.onClose(() => {
      clearInterval(heartbeatTimer);
      resolve(fullText);
    });
  });

  const timeout = new Promise<string>((resolve) =>
    setTimeout(() => {
      clearInterval(heartbeatTimer);
      resolve(fullText);
    }, timeoutMs)
  );

  return Promise.race([bridgeClose, timeout]);
}
