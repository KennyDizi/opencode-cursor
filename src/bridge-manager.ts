/**
 * Bridge lifecycle management.
 *
 * Spawns the Node H2 bridge subprocess, manages active bridges keyed by
 * conversation, and provides the startBridge helper.
 */
import { dirname, resolve as pathResolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CURSOR_API_URL } from "./constants.js";
import { frameConnectMessage, makeHeartbeatBytes } from "./streaming.js";
import type { PendingExec } from "./tool-executor.js";
import type { McpToolDefinition } from "./proto/index.js";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const BRIDGE_PATH = pathResolve(MODULE_DIR, "h2-bridge.mjs");

/** A bridge kept alive across requests for tool result continuation. */
export interface ActiveBridge {
  bridge: Bridge;
  heartbeatTimer: NodeJS.Timeout;
  blobStore: Map<string, Uint8Array>;
  mcpTools: McpToolDefinition[];
  pendingExecs: PendingExec[];
}

// Re-export so proxy.ts can use PendingExec without another import
export type { PendingExec } from "./tool-executor.js";

/**
 * Registry for active bridges, keyed by conversation session.
 * Can be replaced (injected) for testing or multi-instance support.
 */
export class BridgeRegistry {
  readonly #bridges = new Map<string, ActiveBridge>();

  set(key: string, bridge: ActiveBridge): void {
    this.#bridges.set(key, bridge);
  }

  get(key: string): ActiveBridge | undefined {
    return this.#bridges.get(key);
  }

  delete(key: string): boolean {
    return this.#bridges.delete(key);
  }

  has(key: string): boolean {
    return this.#bridges.has(key);
  }

  values(): IterableIterator<ActiveBridge> {
    return this.#bridges.values();
  }

  clear(): void {
    this.#bridges.clear();
  }

  get size(): number {
    return this.#bridges.size;
  }
}

/** Singleton instance used throughout the proxy. */
export const bridgeRegistry = new BridgeRegistry();

/** Length-prefix a message: [4-byte BE length][payload] */
function lpEncode(data: Uint8Array): Buffer {
  const buf = Buffer.alloc(4 + data.length);
  buf.writeUInt32BE(data.length, 0);
  buf.set(data, 4);
  return buf;
}

/** Bridge handle returned by spawnBridge. */
interface Bridge {
  proc: ReturnType<typeof Bun.spawn>;
  write: (data: Uint8Array) => void;
  end: () => void;
  onData: (cb: (chunk: Buffer) => void) => void;
  onClose: (cb: (code: number) => void) => void;
  /** True while the bridge subprocess is still running. */
  get alive(): boolean;
}

/**
 * Spawn the Node H2 bridge and return read/write handles.
 * The bridge uses length-prefixed framing on stdin/stdout.
 */
function spawnBridge(accessToken: string): Bridge {
  const proc = Bun.spawn(["node", BRIDGE_PATH], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "ignore",
  });

  const config = JSON.stringify({
    accessToken,
    url: CURSOR_API_URL,
    path: "/agent.v1.AgentService/Run",
  });
  proc.stdin.write(lpEncode(new TextEncoder().encode(config)));

  const cbs = {
    data: null as ((chunk: Buffer) => void) | null,
    close: null as ((code: number) => void) | null,
  };

  // Track exit state so late onClose registrations fire immediately.
  let exited = false;
  let exitCode = 1;

  (async () => {
    const reader = proc.stdout.getReader();
    let pending = Buffer.alloc(0);

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        pending = Buffer.concat([pending, Buffer.from(value)]);

        while (pending.length >= 4) {
          const len = pending.readUInt32BE(0);
          if (pending.length < 4 + len) break;
          const payload = pending.subarray(4, 4 + len);
          pending = pending.subarray(4 + len);
          cbs.data?.(Buffer.from(payload));
        }
      }
    } catch {
      // Stream ended
    }

    const code = (await proc.exited) ?? 1;
    exited = true;
    exitCode = code;
    cbs.close?.(code);
  })();

  return {
    proc,
    get alive() {
      return !exited;
    },
    write(data) {
      try {
        proc.stdin.write(lpEncode(data));
      } catch {}
    },
    end() {
      try {
        proc.stdin.write(lpEncode(new Uint8Array(0)));
        proc.stdin.end();
      } catch {}
    },
    onData(cb) {
      cbs.data = cb;
    },
    onClose(cb) {
      if (exited) {
        // Process already exited — invoke immediately so streams don't hang.
        queueMicrotask(() => cb(exitCode));
      } else {
        cbs.close = cb;
      }
    },
  };
}

/** Spawn a bridge, send the initial request frame, and start heartbeat. */
function startBridge(
  accessToken: string,
  requestBytes: Uint8Array
): { bridge: Bridge; heartbeatTimer: NodeJS.Timeout } {
  const bridge = spawnBridge(accessToken);
  bridge.write(frameConnectMessage(requestBytes));
  const heartbeatTimer = setInterval(() => bridge.write(makeHeartbeatBytes()), 5_000);
  return { bridge, heartbeatTimer };
}

export { spawnBridge, startBridge };
