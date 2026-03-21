import { describe, expect, test } from "bun:test";
import { getTokenExpiry, InMemoryAuthStore, type CursorCredentials } from "../../src/auth.js";

describe("getTokenExpiry", () => {
  test("parses a valid JWT with exp claim", () => {
    // JWT with exp = 1735689600 (2025-01-01 00:00:00 UTC)
    // Payload: {"exp":1735689600,"iat":1735603200}
    const payload = btoa(JSON.stringify({ exp: 1735689600, iat: 1735603200 }));
    const token = `header.${payload}.signature`;
    const expiry = getTokenExpiry(token);
    // Should be exp * 1000 - 5 minutes
    expect(expiry).toBe(1735689600 * 1000 - 5 * 60 * 1000);
  });

  test("handles base64url encoding (different from base64)", () => {
    // JWT uses base64url encoding (replace - with + and _ with /)
    const payload = btoa(JSON.stringify({ exp: 1735689600, iat: 1735603200 }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const token = `header.${payload}.signature`;
    const expiry = getTokenExpiry(token);
    expect(expiry).toBe(1735689600 * 1000 - 5 * 60 * 1000);
  });

  test("returns 1 hour from now for malformed JWT", () => {
    const token = "not-a-jwt";
    const before = Date.now() + 3600 * 1000;
    const expiry = getTokenExpiry(token);
    const after = Date.now() + 3600 * 1000;
    expect(expiry).toBeGreaterThanOrEqual(before - 1000);
    expect(expiry).toBeLessThanOrEqual(after + 1000);
  });

  test("returns 1 hour from now for JWT with missing exp", () => {
    const payload = btoa(JSON.stringify({ iat: 1735603200 }));
    const token = `header.${payload}.signature`;
    const before = Date.now() + 3600 * 1000;
    const expiry = getTokenExpiry(token);
    const after = Date.now() + 3600 * 1000;
    expect(expiry).toBeGreaterThanOrEqual(before - 1000);
    expect(expiry).toBeLessThanOrEqual(after + 1000);
  });

  test("returns 1 hour from now for empty token", () => {
    const before = Date.now() + 3600 * 1000;
    const expiry = getTokenExpiry("");
    const after = Date.now() + 3600 * 1000;
    expect(expiry).toBeGreaterThanOrEqual(before - 1000);
    expect(expiry).toBeLessThanOrEqual(after + 1000);
  });

  test("handles JWT with only 2 parts", () => {
    const token = "part1.part2";
    const before = Date.now() + 3600 * 1000;
    const expiry = getTokenExpiry(token);
    const after = Date.now() + 3600 * 1000;
    expect(expiry).toBeGreaterThanOrEqual(before - 1000);
    expect(expiry).toBeLessThanOrEqual(after + 1000);
  });
});

describe("InMemoryAuthStore", () => {
  const store = new InMemoryAuthStore();
  const testCreds: CursorCredentials = {
    access: "test_access_token",
    refresh: "test_refresh_token",
    expires: Date.now() + 3600 * 1000,
  };

  test("get returns null initially", async () => {
    expect(await store.get()).toBeNull();
  });

  test("set and get roundtrips correctly", async () => {
    await store.set(testCreds);
    const retrieved = await store.get();
    expect(retrieved).toEqual(testCreds);
  });

  test("clear removes stored credentials", async () => {
    await store.set(testCreds);
    await store.clear();
    expect(await store.get()).toBeNull();
  });

  test("overwrites previous credentials on set", async () => {
    await store.set(testCreds);
    const newCreds: CursorCredentials = {
      access: "new_access",
      refresh: "new_refresh",
      expires: Date.now() + 7200 * 1000,
    };
    await store.set(newCreds);
    const retrieved = await store.get();
    expect(retrieved).toEqual(newCreds);
    expect(retrieved?.access).toBe("new_access");
  });
});
