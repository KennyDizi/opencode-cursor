import { bridgeRegistry } from "./bridge-manager.js";
import { handleChatCompletion } from "./proxy.js";
import {
  parseChatCompletionRequest,
  type ChatCompletionRequest,
  type OpenAIMessage,
  type OpenAIToolDef,
} from "./schemas.js";
import { ZodError } from "zod";
import { proxyRateLimiter } from "./rate-limit.js";
import { logger } from "./logger.js";
import { metrics } from "./metrics.js";

let proxyServer: ReturnType<typeof Bun.serve> | undefined;
let proxyPort: number | undefined;

export function getProxyPort(): number | undefined {
  return proxyPort;
}

export async function startProxy(getAccessToken: () => Promise<string>): Promise<number> {
  if (proxyServer && proxyPort) return proxyPort;

  proxyServer = Bun.serve({
    port: 0,
    idleTimeout: 255,
    async fetch(req) {
      const url = new URL(req.url);
      const start = Date.now();
      const reqLog = logger.child({ method: req.method, path: url.pathname });

      if (req.method === "GET" && url.pathname === "/v1/models") {
        const duration = Date.now() - start;
        metrics.recordRequest(req.method, url.pathname, duration);
        reqLog.info("Request completed", { status: 200, durationMs: duration });
        return new Response(JSON.stringify({ object: "list", data: [] }), {
          headers: { "Content-Type": "application/json" },
        });
      }

      if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
        const clientIp = (req as any).ip ?? "unknown";

        if (!proxyRateLimiter.tryConsume(clientIp)) {
          const duration = Date.now() - start;
          metrics.recordRequest(req.method, url.pathname, duration);
          metrics.recordRateLimitHit();
          const retryAfter = proxyRateLimiter.retryAfterSeconds(clientIp);
          reqLog.warn("Rate limit exceeded", { clientIp, durationMs: duration });
          return new Response(
            JSON.stringify({
              error: { message: "Rate limit exceeded", type: "rate_limit_error" },
            }),
            {
              status: 429,
              headers: {
                "Content-Type": "application/json",
                "Retry-After": String(retryAfter),
              },
            }
          );
        }

        try {
          const rawBody = await req.json();
          const body = parseChatCompletionRequest(rawBody);
          const accessToken = await getAccessToken();
          const response = await handleChatCompletion(body, accessToken);
          const duration = Date.now() - start;
          metrics.recordRequest(req.method, url.pathname, duration);
          reqLog.info("Request completed", {
            status: (response as Response).status ?? 200,
            durationMs: duration,
          });
          return response;
        } catch (err) {
          const duration = Date.now() - start;
          metrics.recordRequest(req.method, url.pathname, duration);

          if (err instanceof ZodError) {
            reqLog.warn("Validation error", { error: err.issues[0]?.message });
            return new Response(
              JSON.stringify({
                error: {
                  message: err.issues[0]?.message ?? "validation_error",
                  type: "invalid_request_error",
                },
              }),
              { status: 400, headers: { "Content-Type": "application/json" } }
            );
          }
          const message = err instanceof Error ? err.message : String(err);
          reqLog.error("Request error", { error: message });
          return new Response(
            JSON.stringify({
              error: { message, type: "server_error", code: "internal_error" },
            }),
            { status: 500, headers: { "Content-Type": "application/json" } }
          );
        }
      }

      metrics.recordRequest(req.method, url.pathname, Date.now() - start);
      return new Response("Not Found", { status: 404 });
    },
  });

  proxyPort = proxyServer.port;
  if (!proxyPort) throw new Error("Failed to bind proxy to a port");
  logger.info("Proxy started", { port: proxyPort });
  return proxyPort;
}

export function stopProxy(): void {
  if (proxyServer) {
    proxyServer.stop();
    proxyServer = undefined;
    proxyPort = undefined;
  }
  for (const active of bridgeRegistry.values()) {
    clearInterval(active.heartbeatTimer);
    active.bridge.end();
  }
  bridgeRegistry.clear();
  proxyRateLimiter.destroy();
  logger.info("Proxy stopped");
}

export { metrics };
export type { ChatCompletionRequest, OpenAIMessage, OpenAIToolDef };
