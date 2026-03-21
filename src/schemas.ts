import { z } from "zod";

export const ContentPartSchema = z.object({
  type: z.string(),
  text: z.string().optional(),
});

export const OpenAIToolCallSchema = z.object({
  id: z.string(),
  type: z.literal("function"),
  function: z.object({
    name: z.string(),
    arguments: z.string(),
  }),
});

export const OpenAIMessageSchema = z
  .object({
    role: z.enum(["system", "user", "assistant", "tool"]),
    content: z.union([z.string(), z.null(), z.array(ContentPartSchema)]).optional(),
    tool_call_id: z.string().optional(),
    tool_calls: z.array(OpenAIToolCallSchema).optional(),
  })
  .transform((msg) => ({
    ...msg,
    content: msg.content ?? null,
  }));

export const OpenAIToolFunctionSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  parameters: z.record(z.string(), z.unknown()).optional(),
});

export const OpenAIToolDefSchema = z.object({
  type: z.literal("function"),
  function: OpenAIToolFunctionSchema,
});

export const ChatCompletionRequestSchema = z.object({
  model: z.string().min(1, "model is required"),
  messages: z.array(OpenAIMessageSchema).min(1, "at least one message is required"),
  stream: z.boolean().optional(),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().positive().optional(),
  tools: z.array(OpenAIToolDefSchema).optional(),
  tool_choice: z.unknown().optional(),
});

export type ChatCompletionRequest = z.infer<typeof ChatCompletionRequestSchema>;

export const OAuthCallbackSchema = z.object({
  code: z.string().optional(),
  state: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

export function parseChatCompletionRequest(body: unknown): ChatCompletionRequest {
  return ChatCompletionRequestSchema.parse(body);
}

export function safeParseChatCompletionRequest(body: unknown) {
  return ChatCompletionRequestSchema.safeParse(body);
}

// Shared types for OpenAI compatibility layer

export interface OpenAIToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ContentPart {
  type: string;
  text?: string;
}

export interface OpenAIMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null | ContentPart[];
  tool_call_id?: string;
  tool_calls?: OpenAIToolCall[];
}

export interface OpenAIToolDef {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}
