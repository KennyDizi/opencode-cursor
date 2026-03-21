import { create, toBinary } from "@bufbuild/protobuf";
import { AgentClientMessageSchema, ClientHeartbeatSchema } from "./proto/index.js";
import { CONNECT_END_STREAM_FLAG } from "./constants.js";

export { CONNECT_END_STREAM_FLAG };

export function frameConnectMessage(data: Uint8Array, flags = 0): Buffer {
  const frame = Buffer.alloc(5 + data.length);
  frame[0] = flags;
  frame.writeUInt32BE(data.length, 1);
  frame.set(data, 5);
  return frame;
}

export function makeHeartbeatBytes(): Uint8Array {
  const heartbeat = create(AgentClientMessageSchema, {
    message: {
      case: "clientHeartbeat",
      value: create(ClientHeartbeatSchema, {}),
    },
  });
  return frameConnectMessage(toBinary(AgentClientMessageSchema, heartbeat));
}

export interface SSEChunk {
  id: string;
  object: "chat.completion.chunk";
  created: number;
  model: string;
  choices: Array<{
    index: number;
    delta: Record<string, unknown>;
    finish_reason: string | null;
  }>;
}

export interface StreamState {
  thinkingActive: boolean;
  toolCallIndex: number;
  pendingExecs: Array<{
    execId: string;
    execMsgId: number;
    toolCallId: string;
    toolName: string;
    decodedArgs: string;
  }>;
}

export function makeSSEChunk(
  completionId: string,
  created: number,
  modelId: string,
  delta: Record<string, unknown>,
  finishReason: string | null = null
): SSEChunk {
  return {
    id: completionId,
    object: "chat.completion.chunk",
    created,
    model: modelId,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  };
}

export function encodeSSEEvent(data: object): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`);
}

export function encodeSSEDone(): Uint8Array {
  return new TextEncoder().encode("data: [DONE]\n\n");
}
