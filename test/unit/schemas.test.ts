import { describe, expect, test } from "bun:test";
import {
  ChatCompletionRequestSchema,
  safeParseChatCompletionRequest,
  OAuthCallbackSchema,
} from "../../src/schemas.js";

describe("ChatCompletionRequestSchema", () => {
  test("parses a valid minimal request", () => {
    const result = ChatCompletionRequestSchema.parse({
      model: "claude-3-5-sonnet",
      messages: [{ role: "user", content: "hello" }],
    });
    expect(result.model).toBe("claude-3-5-sonnet");
    expect(result.messages).toHaveLength(1);
  });

  test("parses a request with tools", () => {
    const result = ChatCompletionRequestSchema.parse({
      model: "claude-3-5-sonnet",
      messages: [{ role: "user", content: "hello" }],
      tools: [
        {
          type: "function",
          function: {
            name: "get_weather",
            description: "Get the weather",
            parameters: {
              type: "object",
              properties: {
                city: { type: "string" },
              },
            },
          },
        },
      ],
    });
    expect(result.tools).toHaveLength(1);
    expect(result.tools![0].function.name).toBe("get_weather");
  });

  test("parses a request with system message", () => {
    const result = ChatCompletionRequestSchema.parse({
      model: "claude-3-5-sonnet",
      messages: [
        { role: "system", content: "You are helpful." },
        { role: "user", content: "hello" },
      ],
    });
    expect(result.messages[0].role).toBe("system");
  });

  test("parses a request with assistant tool calls", () => {
    const result = ChatCompletionRequestSchema.parse({
      model: "claude-3-5-sonnet",
      messages: [
        { role: "user", content: "What's the weather?" },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call_123",
              type: "function",
              function: {
                name: "get_weather",
                arguments: '{"city":"San Francisco"}',
              },
            },
          ],
        },
      ],
    });
    expect(result.messages[1].tool_calls).toHaveLength(1);
    expect(result.messages[1].tool_calls![0].id).toBe("call_123");
  });

  test("parses a request with tool result", () => {
    const result = ChatCompletionRequestSchema.parse({
      model: "claude-3-5-sonnet",
      messages: [
        { role: "user", content: "What's the weather?" },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call_123",
              type: "function",
              function: {
                name: "get_weather",
                arguments: '{"city":"San Francisco"}',
              },
            },
          ],
        },
        {
          role: "tool",
          tool_call_id: "call_123",
          content: "Sunny, 72°F",
        },
      ],
    });
    const toolMsg = result.messages[2];
    expect(toolMsg.role).toBe("tool");
    expect(toolMsg.tool_call_id).toBe("call_123");
  });

  test("rejects a request with empty messages", () => {
    expect(() =>
      ChatCompletionRequestSchema.parse({
        model: "claude-3-5-sonnet",
        messages: [],
      })
    ).toThrow();
  });

  test("rejects a request with missing model", () => {
    expect(() =>
      ChatCompletionRequestSchema.parse({
        messages: [{ role: "user", content: "hello" }],
      })
    ).toThrow();
  });

  test("rejects a request with invalid role", () => {
    expect(() =>
      ChatCompletionRequestSchema.parse({
        model: "claude-3-5-sonnet",
        messages: [{ role: "invalid", content: "hello" }],
      })
    ).toThrow();
  });

  test("rejects a request with invalid tool type", () => {
    expect(() =>
      ChatCompletionRequestSchema.parse({
        model: "claude-3-5-sonnet",
        messages: [{ role: "user", content: "hello" }],
        tools: [
          {
            type: "invalid",
            function: { name: "foo" },
          },
        ],
      })
    ).toThrow();
  });

  test("accepts null content", () => {
    const result = ChatCompletionRequestSchema.parse({
      model: "claude-3-5-sonnet",
      messages: [{ role: "assistant", content: null }],
    });
    expect(result.messages[0].content).toBeNull();
  });

  test("accepts array content", () => {
    const result = ChatCompletionRequestSchema.parse({
      model: "claude-3-5-sonnet",
      messages: [
        {
          role: "user",
          content: [{ type: "text", text: "Hello" }],
        },
      ],
    });
    expect(Array.isArray(result.messages[0].content)).toBe(true);
  });

  test("safeParse returns success result for valid input", () => {
    const result = safeParseChatCompletionRequest({
      model: "claude-3-5-sonnet",
      messages: [{ role: "user", content: "hello" }],
    });
    expect(result.success).toBe(true);
  });

  test("safeParse returns error result for invalid input", () => {
    const result = safeParseChatCompletionRequest({
      messages: [],
    });
    expect(result.success).toBe(false);
  });
});

describe("OAuthCallbackSchema", () => {
  test("parses a success callback", () => {
    const result = OAuthCallbackSchema.parse({
      code: "auth_code_123",
      state: "random_state",
    });
    expect(result.code).toBe("auth_code_123");
    expect(result.state).toBe("random_state");
  });

  test("parses an error callback", () => {
    const result = OAuthCallbackSchema.parse({
      error: "access_denied",
      error_description: "User denied the request",
    });
    expect(result.error).toBe("access_denied");
    expect(result.error_description).toBe("User denied the request");
  });

  test("parses an empty callback", () => {
    const result = OAuthCallbackSchema.parse({});
    expect(result).toEqual({});
  });
});
