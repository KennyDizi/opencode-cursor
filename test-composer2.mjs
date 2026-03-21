import { startProxy, stopProxy } from "./dist/proxy-server.js";
import { readFileSync } from "node:fs";

const auth = JSON.parse(readFileSync(process.env.HOME + "/.local/share/opencode/auth.json", "utf8"));
const accessToken = auth.cursor.access;

const port = await startProxy(async () => accessToken);
console.log(`[test] Proxy on port ${port}`);

const response = await fetch(`http://localhost:${port}/v1/chat/completions`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    model: "composer-2",
    messages: [
      { role: "system", content: "You are a helpful assistant. Be very brief." },
      { role: "user", content: "Say exactly: Hello, proxy is working! Nothing else." },
    ],
    stream: true,
  }),
});

console.log(`[test] Status: ${response.status}`);

const reader = response.body.getReader();
const decoder = new TextDecoder();
let output = "";
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  const chunk = decoder.decode(value, { stream: true });
  output += chunk;
}

console.log(`[test] Raw SSE output:\n${output}`);

stopProxy();
process.exit(0);
