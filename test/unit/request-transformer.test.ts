import { describe, expect, test } from "bun:test";
import {
  textContent,
  parseMessages,
  buildMcpToolDefinitions,
  buildCursorRequest,
} from "../../src/request-transformer.js";
import type { OpenAIToolDef } from "../../src/schemas.js";

describe("textContent", () => {
  test("returns empty string for null", () => {
    expect(textContent(null)).toBe("");
  });

  test("returns string as-is", () => {
    expect(textContent("Hello, world!")).toBe("Hello, world!");
  });

  test("joins array of text parts", () => {
    const content = [
      { type: "text", text: "Hello" },
      { type: "text", text: "World" },
    ];
    expect(textContent(content)).toBe("Hello\nWorld");
  });

  test("filters out non-text parts", () => {
    const content = [
      { type: "text", text: "Hello" },
      { type: "image", data: "..." },
      { type: "text", text: "World" },
    ];
    expect(textContent(content)).toBe("Hello\nWorld");
  });

  test("returns empty string for empty array", () => {
    expect(textContent([])).toBe("");
  });
});

describe("parseMessages", () => {
  test("extracts system prompt", () => {
    const result = parseMessages([
      { role: "system", content: "You are helpful." },
      { role: "user", content: "Hello" },
    ]);
    expect(result.systemPrompt).toBe("You are helpful.");
    expect(result.userText).toBe("Hello");
  });

  test("extracts last user message", () => {
    const result = parseMessages([
      { role: "user", content: "First" },
      { role: "user", content: "Last" },
    ]);
    expect(result.userText).toBe("Last");
  });

  test("single user message with no assistant reply", () => {
    const result = parseMessages([{ role: "user", content: "Hi" }]);
    expect(result.userText).toBe("Hi");
    expect(result.turns).toEqual([]);
  });

  test("user followed by assistant - last pair popped to userText", () => {
    // When assistant follows user, pair is formed then popped at end
    // (pendingUser cleared; at end pendingUser empty, pairs.length>0)
    const result = parseMessages([
      { role: "user", content: "Hi" },
      { role: "assistant", content: "Hello!" },
    ]);
    expect(result.userText).toBe("Hi");
    expect(result.turns).toEqual([]);
  });

  test("skips assistant messages without preceding user", () => {
    const result = parseMessages([{ role: "assistant", content: "Hi" }]);
    expect(result.turns).toEqual([]);
    expect(result.userText).toBe("");
  });

  test("collects tool results", () => {
    const result = parseMessages([
      { role: "user", content: "What's the weather?" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: { name: "get_weather", arguments: "{}" },
          },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: "Sunny" },
    ]);
    expect(result.toolResults).toEqual([{ toolCallId: "call_1", content: "Sunny" }]);
  });

  test("multiple turns - later user message becomes userText", () => {
    const result = parseMessages([
      { role: "user", content: "Hi" },
      { role: "assistant", content: "Hello!" },
      { role: "user", content: "How are you?" },
    ]);
    // First exchange in turns; second user message becomes userText
    expect(result.userText).toBe("How are you?");
    expect(result.turns).toEqual([{ userText: "Hi", assistantText: "Hello!" }]);
  });

  test("defaults system prompt", () => {
    const result = parseMessages([{ role: "user", content: "Hi" }]);
    expect(result.systemPrompt).toBe("You are a helpful assistant.");
  });

  test("handles content arrays", () => {
    const result = parseMessages([
      {
        role: "user",
        content: [{ type: "text", text: "Array content" }],
      },
    ]);
    expect(result.userText).toBe("Array content");
  });
});

describe("buildMcpToolDefinitions", () => {
  test("converts a single tool definition", () => {
    const tools: OpenAIToolDef[] = [
      {
        type: "function",
        function: {
          name: "get_weather",
          description: "Get weather for a city",
          parameters: {
            type: "object",
            properties: {
              city: { type: "string" },
            },
          },
        },
      },
    ];
    const result = buildMcpToolDefinitions(tools);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("get_weather");
    expect(result[0].description).toBe("Get weather for a city");
    expect(result[0].providerIdentifier).toBe("opencode");
    expect(result[0].toolName).toBe("get_weather");
  });

  test("handles tools without description", () => {
    const tools: OpenAIToolDef[] = [
      {
        type: "function",
        function: { name: "no_desc" },
      },
    ];
    const result = buildMcpToolDefinitions(tools);
    expect(result[0].description).toBe("");
  });

  test("handles tools without parameters", () => {
    const tools: OpenAIToolDef[] = [
      {
        type: "function",
        function: { name: "no_params" },
      },
    ];
    const result = buildMcpToolDefinitions(tools);
    expect(result).toHaveLength(1);
    expect(result[0].toolName).toBe("no_params");
  });

  test("maps all tools", () => {
    const tools: OpenAIToolDef[] = [
      { type: "function", function: { name: "foo" } },
      { type: "function", function: { name: "bar" } },
      { type: "function", function: { name: "baz" } },
    ];
    const result = buildMcpToolDefinitions(tools);
    expect(result).toHaveLength(3);
    expect(result.map((t) => t.name)).toEqual(["foo", "bar", "baz"]);
  });
});

describe("buildCursorRequest", () => {
  test("creates a valid request payload", () => {
    const result = buildCursorRequest("claude-3-5-sonnet", "You are helpful.", "Hello", []);
    expect(result.requestBytes).toBeInstanceOf(Uint8Array);
    expect(result.requestBytes.length).toBeGreaterThan(0);
    expect(result.blobStore).toBeInstanceOf(Map);
    expect(result.mcpTools).toEqual([]);
  });

  test("includes system prompt in blob store", () => {
    const result = buildCursorRequest("claude-3-5-sonnet", "You are helpful.", "Hello", []);
    expect(result.blobStore.size).toBeGreaterThan(0);
  });

  test("handles conversation turns", () => {
    const result = buildCursorRequest("claude-3-5-sonnet", "You are helpful.", "Last message", [
      { userText: "First", assistantText: "First response" },
      { userText: "Second", assistantText: "Second response" },
    ]);
    expect(result.requestBytes.length).toBeGreaterThan(0);
  });
});
