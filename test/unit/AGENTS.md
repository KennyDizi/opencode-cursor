# TEST/UNIT

**Framework:** Bun test runner (`import { describe, expect, test } from "bun:test"`)

## FILES

| File | Tests | What It Covers |
|------|-------|----------------|
| `auth.test.ts` | 11 | InMemoryAuthStore (get/set/clear), PKCE params, JWT token expiry |
| `schemas.test.ts` | 16 | Zod schemas: ChatCompletionRequest, message roles, temperature/max_tokens, tools |
| `request-transformer.test.ts` | 24 | parseMessages(), textContent(), buildMcpToolDefinitions(), buildCursorRequest() |
| `bridge-registry.test.ts` | 10 | BridgeRegistry map operations (set/get/delete/has/values/clear/size) |

## CONVENTIONS

- `*.test.ts` naming (Bun convention, not `*.spec.ts`)
- `describe`/`test` blocks — no standalone functions
- Import from `../../src/*` (mirrors src structure)
- `beforeEach`/`afterEach` NOT used here — pure unit tests, no side effects

## RUN

```bash
bun test test/unit/
```
