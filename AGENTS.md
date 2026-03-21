# OPENCODE-CURSOR PLUGIN

**Generated:** 2026-03-21
**Commit:** c5ec3c1 (upstream)

OpenCode plugin that connects Cursor's API to OpenCode via OAuth, model discovery, and a local OpenAI-compatible proxy. Translates OpenAI `/v1/chat/completions` requests to Cursor's gRPC Connect protocol.

## STRUCTURE

```
src/
├── cursor-plugin.ts   # Plugin entry — exports CursorAuthPlugin
├── proxy-server.ts   # Bun HTTP server (startProxy/stopProxy)
├── proxy.ts          # Request routing — OpenAI → Cursor transform
├── auth.ts           # OAuth PKCE flow + InMemoryAuthStore
├── models.ts         # Cursor model discovery via gRPC
├── bridge-manager.ts # Spawns h2-bridge subprocess, BridgeRegistry
├── h2-bridge.mjs     # Node.js HTTP/2 bridge (child process)
├── rate-limit.ts     # In-memory rate limiter (sliding window)
├── circuit-breaker.ts# Bridge circuit breaker (CLOSED/OPEN/HALF_OPEN)
├── metrics.ts        # Request counters, histograms, bridge lifecycle
├── logger.ts         # Structured JSON logger (stderr, LOG_LEVEL env)
├── schemas.ts        # Zod schemas for ChatCompletionRequest
├── streaming.ts       # Connect protocol frame encoding/decoding
├── request-transformer.ts  # parseMessages, buildCursorRequest, buildMcpToolDefinitions
├── tool-executor.ts   # MCP tool execution, processServerMessage
├── constants.ts       # Cursor API URLs, timeouts, client versions
├── health.ts         # Health check endpoint
├── pkce.ts           # PKCE verifier/challenge helpers
└── proto/
    ├── AGENTS.md      # Local rules for generated protobufs
    ├── index.ts     # Barrel re-export (DO NOT edit)
    └── agent_pb.ts  # Generated — DO NOT EDIT, regenerate via buf

test/
├── smoke.ts          # Smoke tests (standalone script, bun test/smoke.ts)
├── unit/             # bun test test/unit/ — 4 test files
└── integration/     # bun test --timeout=60000 test/integration/ — 1 test file
```

## WHERE TO LOOK

| Task | Location | Notes |
|------|----------|-------|
| Plugin bootstrap / auth loader | `src/cursor-plugin.ts` | `CursorAuthPlugin`, OAuth refresh, model registration |
| Add new proxy endpoint | `src/proxy-server.ts` | Bun.serve fetch handler |
| Change auth flow | `src/auth.ts` | `AuthStore` interface for testability |
| Add request validation | `src/schemas.ts` | Zod schema, imported in proxy-server |
| Bridge/stream debugging | `src/streaming.ts` + `src/bridge-manager.ts` | Length-prefixed framing |
| Tool call handling | `src/tool-executor.ts` | `processServerMessage`, `executeMcpTool` |
| Adjust CI workflow | `.github/workflows/ci.yml` | Bun install, typecheck, build, format, smoke, unit |
| Modify protobuf types | Regenerate `src/proto/agent_pb.ts` | No proto source in repo |
| Rate limiting logic | `src/rate-limit.ts` | `proxyRateLimiter` singleton |
| Metrics snapshot | `src/metrics.ts` | `metrics.snapshot()` |

## CODE MAP

| Symbol | Type | Location | Role |
|--------|------|----------|------|
| `CursorAuthPlugin` | const/plugin | `src/cursor-plugin.ts` | Main OpenCode plugin export |
| `startProxy` | fn | `src/proxy-server.ts` | Start HTTP proxy, returns port |
| `stopProxy` | fn | `src/proxy-server.ts` | Stop proxy + cleanup bridges |
| `handleChatCompletion` | fn | `src/proxy.ts` | Route to streaming/non-streaming |
| `createBridgeStreamResponse` | fn | `src/proxy.ts` | SSE ReadableStream with AbortSignal.cancel() |
| `collectFullResponse` | fn | `src/proxy.ts` | Non-streaming, 30s timeout |
| `spawnBridge` | fn | `src/bridge-manager.ts` | Bun spawn h2-bridge subprocess |
| `BridgeRegistry` | class | `src/bridge-manager.ts` | Map of active bridges by key |
| `processServerMessage` | fn | `src/tool-executor.ts` | Parse AgentServerMessage → SSE chunks |
| `parseMessages` | fn | `src/request-transformer.ts` | Extract session turns from messages |
| `buildCursorRequest` | fn | `src/request-transformer.ts` | OpenAI → Cursor protobuf |
| `proxyRateLimiter` | singleton | `src/rate-limit.ts` | 60 req/min per IP |
| `bridgeCircuitBreaker` | singleton | `src/circuit-breaker.ts` | Per-bridge fault tolerance |
| `metrics` | singleton | `src/metrics.ts` | `recordRequest`, `snapshot()` |
| `AuthStore` | interface | `src/auth.ts` | Pluggable auth storage |
| `InMemoryAuthStore` | class | `src/auth.ts` | Default in-memory implementation |

## CONVENTIONS (THIS PROJECT)

- `src/cursor-plugin.ts` imports from `./proxy-server` (NOT `./proxy`) — proxy is internal
- All proto imports use `./proto` (barrel), never `./proto/agent_pb`
- `h2-bridge.mjs` is **Node.js** (Bun's `node:http2` is broken against Cursor's API)
- Biome used instead of ESLint/Prettier
- Bun test runner (`bun test`), NOT Jest/Vitest
- `test/integration/` uses `beforeEach`/`afterEach` to start/stop live proxy on random port
- `smoke.ts` is a standalone script (not `describe`/`test` blocks)
- Proto files excluded from linting via `overrides` in biome.json
- ESM module system (`import`/`export`, no `require`)
- Shared state via singletons: `bridgeRegistry`, `proxyRateLimiter`, `bridgeCircuitBreaker`, `metrics`, `logger`
- No root `src/index.ts` — each module imported directly by path

## ANTI-PATTERNS (THIS PROJECT)

- **Never** import `h2-bridge.mjs` in TypeScript — it's a Node child process
- **Never** call `req.json()` before rate limit check (proxy-server.ts order matters)
- **Never** use `req.ip` directly — Bun Request type doesn't expose it, cast `(req as any).ip`
- **Never** modify `src/proto/agent_pb.ts` — it's generated, changes will be overwritten

## BUILD

```bash
bun run build        # tsc + copy h2-bridge.mjs to dist/
bun run check        # typecheck + format:check + lint
bun test/smoke.ts   # Smoke tests only
bun test test/unit/ # Unit tests
bun test --timeout=60000 test/integration/  # Integration (slow)
./install-Oh-my-OpenCursor.sh --ci  # Full local pipeline
```

## NOTES

- Proxy port is **dynamic** (assigned on startup) — plugin learns it via callback
- Bridge uses **length-prefixed stdin/stdout** framing (4-byte BE length + payload)
- `collectFullResponse` has 30s timeout to prevent hangs when Cursor returns nothing
- `ReadableStream.cancel()` callback cleans up bridge on client disconnect (AbortSignal)
- Generated proto is committed (no `.proto` source files in repo)
- Integration tests are **NOT** in CI — run locally: `bun test --timeout=60000 test/integration/`
- `LOG_LEVEL=info` enables verbose proxy traffic on stderr (default: silent for clean TUI)
- Node.js >= 18 required for `h2-bridge.mjs` child process
