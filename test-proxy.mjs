/**
 * Manual test: start the proxy, send a request with cursor/composer-2, observe output.
 *
 * Usage: bun test-proxy.mjs
 */
import { startProxy, stopProxy } from "./dist/proxy-server.js";
import { readFileSync } from "node:fs";

// Read auth from OpenCode's auth store
const auth = JSON.parse(readFileSync(process.env.HOME + "/.local/share/opencode/auth.json", "utf8"));
const cursorAuth = auth.cursor;
if (!cursorAuth) {
  console.error("No cursor auth found in ~/.local/share/opencode/auth.json");
  process.exit(1);
}

const accessToken = cursorAuth.access;
console.log("[test] Access token (first 30 chars):", accessToken.slice(0, 30) + "...");

// Start proxy
const port = await startProxy(async () => accessToken);
console.log("[test] Proxy started on port:", port);

// Send a chat completion request
const requestBody = {
  model: "cursor/composer-2",
  messages: [
    { role: "system", content: "You are a helpful assistant. Be very brief." },
    { role: "user", content: "Say exactly: Hello, proxy is working! Nothing else." },
  ],
  stream: false, // non-streaming for easier observation
};

console.log("[test] Sending POST /v1/chat/completions with model:", requestBody.model);
console.log("[test] Request body:", JSON.stringify(requestBody, null, 2));

try {
  const response = await fetch(`http://localhost:${port}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestBody),
  });

  console.log("[test] Response status:", response.status);
  console.log("[test] Response headers:", Object.fromEntries(response.headers.entries()));

  const text = await response.text();
  console.log("[test] Response body (raw):");
  console.log(text);

  // Try to parse as JSON for pretty print
  try {
    const json = JSON.parse(text);
    console.log("[test] Response body (parsed):");
    console.log(JSON.stringify(json, null, 2));
  } catch {
    console.log("[test] (Response was not valid JSON)");
  }
} catch (err) {
  console.error("[test] Fetch error:", err);
} finally {
  // Cleanup
  console.log("[test] Stopping proxy...");
  stopProxy();
  console.log("[test] Done.");
  process.exit(0);
}
