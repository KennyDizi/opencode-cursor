/**
 * Centralized Cursor protocol constants.
 *
 * All magic values that span the proxy, bridge, and model-discovery layers
 * live here. This ensures version numbers, timeouts, and URLs are aligned
 * end-to-end.
 */

// --- Cursor API ---

export const CURSOR_API_URL = "https://api2.cursor.sh";

// NOTE: Both models.ts and h2-bridge.mjs must use the SAME client version.
// Update this value when Cursor bumps their CLI protocol.
export const CURSOR_CLIENT_VERSION = "cli-2026.02.13-41ac335";
export const CURSOR_CLIENT_TYPE = "cli";

// gRPC path for model discovery
export const CURSOR_GET_USABLE_MODELS_PATH = "/agent.v1.AgentService/GetUsableModels";

// gRPC path for chat completions (Run streaming)
export const CURSOR_RUN_PATH = "/agent.v1.AgentService/Run";

// --- Model defaults ---

export const DEFAULT_CONTEXT_WINDOW = 200_000;
export const DEFAULT_MAX_TOKENS = 64_000;

// --- Timeouts (milliseconds) ---

/** Timeout for the initial bridge connection. */
export const BRIDGE_CONNECT_TIMEOUT_MS = 30_000;

/** Idle timeout after the bridge receives any frame. */
export const BRIDGE_IDLE_TIMEOUT_MS = 120_000;

/** Interval between heartbeat frames while a bridge is active. */
export const BRIDGE_HEARTBEAT_INTERVAL_MS = 5_000;

/** Max time to wait for a full non-streaming response before giving up. */
export const BRIDGE_RESPONSE_TIMEOUT_MS = 30_000;

/** Timeout for fetching the usable models list from Cursor's gRPC endpoint. */
export const MODEL_FETCH_TIMEOUT_MS = 5_000;

// --- Connect protocol ---

/** Connect protocol end-stream flag (sent as the 1-byte frame flags field). */
export const CONNECT_END_STREAM_FLAG = 0b00000010;

// --- Proxy server ---

export const SSE_HEADERS = {
  "Content-Type": "text/event-stream",
  "Cache-Control": "no-cache",
  Connection: "keep-alive",
} as const;
