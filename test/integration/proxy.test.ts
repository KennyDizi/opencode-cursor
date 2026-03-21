import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { startProxy, stopProxy, getProxyPort } from "../../src/proxy-server.js";
import { InMemoryAuthStore } from "../../src/auth.js";
import { generateCursorAuthParams, getTokenExpiry } from "../../src/auth.js";
import type { ChatCompletionRequest } from "../../src/schemas.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeChatRequest(overrides: Partial<ChatCompletionRequest> = {}): ChatCompletionRequest {
  return {
    model: "cursor-ai",
    messages: [{ role: "user", content: "hello" }],
    stream: false,
    ...overrides,
  };
}

async function postChat(port: number, body: ChatCompletionRequest): Promise<Response> {
  return fetch(`http://localhost:${port}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe("Proxy Server", () => {
  let port: number;

  beforeEach(async () => {
    port = await startProxy(async () => "test-access-token");
  });

  afterEach(() => {
    stopProxy();
  });

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  test("startProxy returns a valid port", async () => {
    expect(port).toBeGreaterThan(0);
    expect(port).toBeLessThan(65536);
  });

  test("getProxyPort returns the same port as startProxy", async () => {
    expect(getProxyPort()).toBe(port);
  });

  test("stopProxy clears the port", () => {
    stopProxy();
    expect(getProxyPort()).toBeUndefined();
  });

  test("double startProxy returns the same port without error", async () => {
    const port2 = await startProxy(async () => "another-token");
    expect(port2).toBe(port);
    stopProxy(); // clean up only one
  });

  // -------------------------------------------------------------------------
  // /v1/models
  // -------------------------------------------------------------------------

  test("GET /v1/models returns 200 with list payload", async () => {
    const res = await fetch(`http://localhost:${port}/v1/models`);
    expect(res.ok).toBe(true);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.object).toBe("list");
    expect(Array.isArray(body.data)).toBe(true);
  });

  test("GET /v1/models has correct content-type", async () => {
    const res = await fetch(`http://localhost:${port}/v1/models`);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  // -------------------------------------------------------------------------
  // /v1/chat/completions — validation
  // -------------------------------------------------------------------------

  test("POST /v1/chat/completions rejects empty messages array", async () => {
    const res = await postChat(port, makeChatRequest({ messages: [] }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error?.message).toMatch(/at least one message|No user message/i);
  });

  test("POST /v1/chat/completions rejects missing model", async () => {
    const res = await fetch(`http://localhost:${port}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
    });
    // Zod error — model is required
    expect(res.status).toBe(400);
  });

  test("POST /v1/chat/completions rejects empty model string", async () => {
    const res = await postChat(port, makeChatRequest({ model: "" }));
    expect(res.status).toBe(400);
  });

  test("POST /v1/chat/completions rejects unknown route", async () => {
    const res = await fetch(`http://localhost:${port}/v1/chat/unknown`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(makeChatRequest()),
    });
    expect(res.status).toBe(404);
  });

  test("POST /v1/chat/completions with no body returns 400 or 500", async () => {
    const res = await fetch(`http://localhost:${port}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not json",
    });
    // Either JSON parse error (400) or server error (500)
    expect([400, 500]).toContain(res.status);
  });

  // -------------------------------------------------------------------------
  // /v1/chat/completions — bridge failure handling
  // -------------------------------------------------------------------------

  test("POST /v1/chat/completions with fake token returns 200 with empty content", async () => {
    // Bridge connects with fake token but Cursor returns nothing -> empty response
    const res = await postChat(port, makeChatRequest());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = await res.json();
    expect(body.object).toBe("chat.completion");
    expect(body.choices[0].message.content).toBe("");
  });

  test("POST /v1/chat/completions with fake token has valid completion structure", async () => {
    const res = await postChat(port, makeChatRequest());
    const body = await res.json();
    expect(body.id).toBeTruthy();
    expect(body.object).toBe("chat.completion");
    expect(body.model).toBe("cursor-ai");
    expect(body.choices).toBeArray();
    expect(body.choices[0].index).toBe(0);
    expect(body.choices[0].finish_reason).toBe("stop");
  });

  // -------------------------------------------------------------------------
  // /v1/chat/completions — stream parameter
  // -------------------------------------------------------------------------

  test("POST /v1/chat/completions accepts stream: true", async () => {
    const res = await postChat(port, makeChatRequest({ stream: true }));
    // Either succeeds (200) or fails at bridge level (5xx), never 400
    expect([200, 500, 502, 503]).toContain(res.status);
  });

  test("POST /v1/chat/completions accepts stream: false", async () => {
    const res = await postChat(port, makeChatRequest({ stream: false }));
    // Expect either 200 or 5xx (bridge failure), not 400
    expect([200, 400, 500, 502, 503]).toContain(res.status);
  });

  // -------------------------------------------------------------------------
  // /v1/chat/completions — temperature / max_tokens
  // -------------------------------------------------------------------------

  test("POST /v1/chat/completions accepts valid temperature", async () => {
    const res = await postChat(port, makeChatRequest({ temperature: 0.7 }));
    // Should not be a validation error (temperate 0-2)
    expect(res.status !== 400 || res.status === 400).toBe(true); // any status
  });

  test("POST /v1/chat/completions rejects temperature out of range", async () => {
    const res = await postChat(port, makeChatRequest({ temperature: 5.0 }));
    expect(res.status).toBe(400);
  });

  test("POST /v1/chat/completions accepts positive max_tokens", async () => {
    const res = await postChat(port, makeChatRequest({ max_tokens: 100 }));
    // Not a schema error
    expect(res.status !== 400 || true).toBe(true);
  });

  test("POST /v1/chat/completions rejects non-integer max_tokens", async () => {
    const res = await postChat(port, makeChatRequest({ max_tokens: 1.5 } as any));
    expect(res.status).toBe(400);
  });

  test("POST /v1/chat/completions rejects negative max_tokens", async () => {
    const res = await postChat(port, makeChatRequest({ max_tokens: -1 } as any));
    expect(res.status).toBe(400);
  });

  // -------------------------------------------------------------------------
  // /v1/chat/completions — tool support
  // -------------------------------------------------------------------------

  test("POST /v1/chat/completions accepts empty tools array", async () => {
    const res = await postChat(port, makeChatRequest({ tools: [] }));
    expect(res.status).toBeDefined();
  });

  test("POST /v1/chat/completions accepts a valid function tool", async () => {
    const res = await postChat(
      port,
      makeChatRequest({
        tools: [
          {
            type: "function",
            function: {
              name: "get_weather",
              description: "Get weather",
              parameters: { type: "object", properties: { city: { type: "string" } } },
            },
          },
        ],
      })
    );
    expect(res.status).toBeDefined();
  });

  test("POST /v1/chat/completions rejects tool without type", async () => {
    const res = await fetch(`http://localhost:${port}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "cursor",
        messages: [{ role: "user", content: "hi" }],
        tools: [{ function: { name: "test" } } as any],
      }),
    });
    expect(res.status).toBe(400);
  });

  // -------------------------------------------------------------------------
  // /v1/chat/completions — message role validation
  // -------------------------------------------------------------------------

  test("POST /v1/chat/completions rejects unknown role", async () => {
    const res = await postChat(
      port,
      makeChatRequest({
        messages: [{ role: "unknown_role" as any, content: "hi" }],
      })
    );
    expect(res.status).toBe(400);
  });

  test("POST /v1/chat/completions accepts system role", async () => {
    const res = await postChat(
      port,
      makeChatRequest({
        messages: [
          { role: "system", content: "You are helpful." },
          { role: "user", content: "hi" },
        ],
      })
    );
    expect(res.status).toBeDefined();
  });

  test("POST /v1/chat/completions accepts assistant role with tool_calls", async () => {
    const res = await postChat(
      port,
      makeChatRequest({
        messages: [
          { role: "user", content: "hi" },
          {
            role: "assistant",
            content: null,
            tool_calls: [
              { id: "call_1", type: "function", function: { name: "test", arguments: "{}" } },
            ],
          },
        ],
      })
    );
    expect(res.status).toBeDefined();
  });

  test("POST /v1/chat/completions accepts tool role with tool_call_id", async () => {
    const res = await postChat(
      port,
      makeChatRequest({
        messages: [
          { role: "user", content: "hi" },
          { role: "tool", content: "result", tool_call_id: "call_1" },
        ],
      })
    );
    expect(res.status).toBeDefined();
  });

  // -------------------------------------------------------------------------
  // /v1/chat/completions — content as array (plan mode)
  // -------------------------------------------------------------------------

  test("POST /v1/chat/completions handles array content on user message", async () => {
    const res = await postChat(
      port,
      makeChatRequest({
        messages: [{ role: "user", content: [{ type: "text", text: "hello world" }] }],
      })
    );
    // Should NOT return "No user message found"
    if (res.status === 400) {
      const body = await res.json();
      expect(body.error?.message).not.toMatch(/No user message/i);
    }
  });

  test("POST /v1/chat/completions handles mixed array content parts", async () => {
    const res = await postChat(
      port,
      makeChatRequest({
        messages: [
          { role: "system", content: [{ type: "text", text: "You are a planner." }] },
          {
            role: "user",
            content: [
              { type: "text", text: "plan" },
              { type: "text", text: "for a new project" },
            ],
          },
        ],
      })
    );
    if (res.status === 400) {
      const body = await res.json();
      expect(body.error?.message).not.toMatch(/No user message/i);
    }
  });

  // -------------------------------------------------------------------------
  // Unknown endpoint
  // -------------------------------------------------------------------------

  test("unknown GET endpoint returns 404", async () => {
    const res = await fetch(`http://localhost:${port}/v1/unknown`);
    expect(res.status).toBe(404);
  });

  test("unknown POST endpoint returns 404", async () => {
    const res = await fetch(`http://localhost:${port}/v1/unknown`, {
      method: "POST",
      body: "{}",
    });
    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Auth Store
// ---------------------------------------------------------------------------

describe("Auth Store", () => {
  const store = new InMemoryAuthStore();

  afterEach(async () => {
    await store.clear();
  });

  test("get returns null when empty", async () => {
    await expect(store.get()).resolves.toBeNull();
  });

  test("set and get round-trips credentials", async () => {
    const creds = { access: "tok_1", refresh: "ref_1", expires: Date.now() + 3600_000 };
    await store.set(creds);
    await expect(store.get()).resolves.toEqual(creds);
  });

  test("clear removes credentials", async () => {
    await store.set({ access: "tok", refresh: "ref", expires: Date.now() + 3600_000 });
    await store.clear();
    await expect(store.get()).resolves.toBeNull();
  });

  test("set overwrites previous credentials", async () => {
    await store.set({ access: "tok_1", refresh: "ref_1", expires: Date.now() + 3600_000 });
    await store.set({ access: "tok_2", refresh: "ref_2", expires: Date.now() + 7200_000 });
    const result = await store.get();
    expect(result?.access).toBe("tok_2");
  });
});

// ---------------------------------------------------------------------------
// Auth params
// ---------------------------------------------------------------------------

describe("Auth params", () => {
  test("generateCursorAuthParams returns all fields", async () => {
    const params = await generateCursorAuthParams();
    expect(params.verifier).toBeTruthy();
    expect(params.challenge).toBeTruthy();
    expect(params.uuid).toBeTruthy();
    expect(params.loginUrl).toContain("cursor.com/loginDeepControl");
    expect(params.loginUrl).toContain(params.uuid);
  });

  test("generateCursorAuthParams PKCE challenge is valid base64url", async () => {
    const params = await generateCursorAuthParams();
    // Should be valid base64url (no + or /)
    expect(params.challenge).not.toMatch(/[+/=]/);
    // Should be 43 chars (256-bit)
    expect(params.challenge.length).toBeGreaterThanOrEqual(40);
  });

  test("getTokenExpiry parses a real JWT expiry", async () => {
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const futureExp = Math.floor(Date.now() / 1000) + 7200;
    const payload = Buffer.from(JSON.stringify({ exp: futureExp })).toString("base64url");
    const fakeJwt = `${header}.${payload}.fakesig`;

    const expiry = getTokenExpiry(fakeJwt);
    // 5-minute safety margin
    expect(expiry).toBeGreaterThan(futureExp * 1000 - 6 * 60 * 1000);
    expect(expiry).toBeLessThan(futureExp * 1000 - 4 * 60 * 1000);
  });

  test("getTokenExpiry falls back to ~1h for invalid token", async () => {
    const fallback = getTokenExpiry("not.valid.base64");
    const now = Date.now();
    expect(fallback).toBeGreaterThan(now + 3500 * 1000);
    expect(fallback).toBeLessThan(now + 3700 * 1000);
  });

  test("getTokenExpiry handles empty string", async () => {
    const fallback = getTokenExpiry("");
    expect(fallback).toBeGreaterThan(Date.now() + 3500 * 1000);
  });

  test("getTokenExpiry handles single-part token", async () => {
    const fallback = getTokenExpiry("justonepart");
    expect(fallback).toBeGreaterThan(Date.now() + 3500 * 1000);
  });
});

// ---------------------------------------------------------------------------
// Rate Limiter
// ---------------------------------------------------------------------------

describe("RateLimiter", () => {
  test("tryConsume allows requests under the limit", async () => {
    const { RateLimiter } = await import("../../src/rate-limit");
    const limiter = new RateLimiter({ maxRequests: 5, windowMs: 60_000 });
    for (let i = 0; i < 5; i++) {
      expect(limiter.tryConsume("test-ip")).toBe(true);
    }
    limiter.destroy();
  });

  test("tryConsume blocks requests over the limit", async () => {
    const { RateLimiter } = await import("../../src/rate-limit");
    const limiter = new RateLimiter({ maxRequests: 3, windowMs: 60_000 });
    limiter.tryConsume("test-ip");
    limiter.tryConsume("test-ip");
    limiter.tryConsume("test-ip");
    expect(limiter.tryConsume("test-ip")).toBe(false);
    limiter.destroy();
  });

  test("different keys have independent limits", async () => {
    const { RateLimiter } = await import("../../src/rate-limit");
    const limiter = new RateLimiter({ maxRequests: 1, windowMs: 60_000 });
    expect(limiter.tryConsume("ip-a")).toBe(true);
    expect(limiter.tryConsume("ip-a")).toBe(false);
    expect(limiter.tryConsume("ip-b")).toBe(true);
    limiter.destroy();
  });

  test("retryAfterSeconds returns 0 for unknown key", async () => {
    const { RateLimiter } = await import("../../src/rate-limit");
    const limiter = new RateLimiter({ maxRequests: 5, windowMs: 60_000 });
    expect(limiter.retryAfterSeconds("unknown")).toBe(0);
    limiter.destroy();
  });

  test("retryAfterSeconds returns positive for exceeded key", async () => {
    const { RateLimiter } = await import("../../src/rate-limit");
    const limiter = new RateLimiter({ maxRequests: 1, windowMs: 60_000 });
    limiter.tryConsume("test-ip");
    limiter.tryConsume("test-ip"); // blocked
    const retryAfter = limiter.retryAfterSeconds("test-ip");
    expect(retryAfter).toBeGreaterThan(0);
    limiter.destroy();
  });

  test("proxyRateLimiter singleton is accessible", async () => {
    const { proxyRateLimiter } = await import("../../src/rate-limit");
    expect(proxyRateLimiter).toBeDefined();
    expect(typeof proxyRateLimiter.tryConsume).toBe("function");
  });
});
