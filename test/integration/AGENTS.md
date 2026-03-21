# TEST/INTEGRATION

**Framework:** Bun test runner — tests hit a live proxy server via HTTP

## FILES

| File | Tests | What It Covers |
|------|-------|----------------|
| `proxy.test.ts` | 47 | Proxy lifecycle, /v1/models, /v1/chat/completions validation, rate limiting, bridge failure, AuthStore, PKCE, RateLimiter class |

**Test helpers in `proxy.test.ts`:**
- `makeChatRequest(overrides)` — factory for ChatCompletionRequest with defaults
- `postChat(port, body)` — POSTs to proxy, 45s AbortSignal timeout

## CONVENTIONS

- `beforeEach` starts proxy on random port via `startProxy(async () => "test-token")`
- `afterEach` calls `stopProxy()` — cleans up bridges + rate limiter
- Integration tests are **slow** (~35-45s) — 60s bun timeout required
- No mocking — real Bun HTTP server, real Zod validation, real bridge subprocess spawns

## RUN

```bash
bun test --timeout=60000 test/integration/
```
