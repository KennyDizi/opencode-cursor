/**
 * Structured logging wrapper.
 *
 * All logging in the application should go through this module rather than
 * bare console.log/error calls. This ensures consistent, structured output
 * that is machine-parseable and can be easily enriched with context.
 *
 * Usage:
 *   import { logger } from "./logger.js";
 *   logger.info({ requestId }, "Request received");
 *   logger.error({ err }, "Failed to process request");
 *
 * For per-request or per-bridge logging, create a child logger:
 *   const reqLog = logger.child({ requestId });
 *   reqLog.info("Processing request");
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogContext {
  [key: string]: unknown;
}

export interface Logger {
  debug(msg: string, ctx?: LogContext): void;
  info(msg: string, ctx?: LogContext): void;
  warn(msg: string, ctx?: LogContext): void;
  error(msg: string, ctx?: LogContext): void;
  child(ctx: LogContext): Logger;
}

const LEVEL_PRIORITY: Record<string, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  off: 99,
};

const currentLevel = (): LogLevel => {
  const env = process.env.LOG_LEVEL ?? "";
  if (env === "debug" || env === "info" || env === "warn" || env === "error") {
    return env;
  }
  // Silent by default — only log when LOG_LEVEL is explicitly set.
  // This prevents JSON log lines from cluttering OpenCode's TUI on stderr.
  return "off" as LogLevel;
};

/** Output a structured log line to stderr. */
function write(level: LogLevel, msg: string, ctx: LogContext = {}): void {
  if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[currentLevel()]) {
    return;
  }
  const entry = {
    level,
    msg,
    time: new Date().toISOString(),
    ...ctx,
  };
  // stderr to avoid mixing with stdout responses
  process.stderr.write(`${JSON.stringify(entry)}\n`);
}

function makeLogger(baseCtx: LogContext = {}): Logger {
  return {
    debug(msg: string, ctx?: LogContext) {
      write("debug", msg, { ...baseCtx, ...ctx });
    },
    info(msg: string, ctx?: LogContext) {
      write("info", msg, { ...baseCtx, ...ctx });
    },
    warn(msg: string, ctx?: LogContext) {
      write("warn", msg, { ...baseCtx, ...ctx });
    },
    error(msg: string, ctx?: LogContext) {
      write("error", msg, { ...baseCtx, ...ctx });
    },
    child(ctx: LogContext): Logger {
      return makeLogger({ ...baseCtx, ...ctx });
    },
  };
}

/** Module-level logger. Replace with pino or similar in production if needed. */
export const logger = makeLogger();
