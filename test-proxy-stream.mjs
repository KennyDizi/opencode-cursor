/**
 * Manual test: start the proxy, send a STREAMING request with cursor/composer-2.
 */
import { startProxy, stopProxy } from "./dist/proxy-server.js";
import { readFileSync } from "node:fs";

const auth = JSON.parse(readFileSync(process.env.HOME + "/.local/share/opencode/auth.json", "utf8"));
const cursorAuth = auth.cursor;
const accessToken = cursorAuth.access;

const port = await startProxy(async () => accessToken);
console.log("[test] Proxy started on port:", port);

const requestBody = {
  model: "cursor/composer-2",
  messages: [
    { role: "system", content: "You are a helpful assistant. Be very brief." },
    { role: "user", content: "Say exactly: Hello, proxy is working! Nothing else." },
  ],
  stream: true,
};

console.log("[test] Sending STREAMING POST /v1/chat/completions with model:", requestBody.model);

try {
  const response = await fetch(`http://localhost:${port}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestBody),
  });

  console.log("[test] Response status:", response.status);
  console.log("[test] Response headers:", Object.fromEntries(response.headers.entries()));

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let fullOutput = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    fullOutput += chunk;
    console.log("[test] SSE chunk:", JSON.stringify(chunk));
  }

  console.log("[test] Full SSE output:");
  console.log(fullOutput);
} catch (err) {
  console.error("[test] Fetch error:", err);
} finally {
  console.log("[test] Stopping proxy...");
  stopProxy();
  process.exit(0);
}
