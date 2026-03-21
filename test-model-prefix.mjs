/**
 * Test: compare cursor/composer-2 (with prefix) vs composer-2 (without prefix)
 */
import { startProxy, stopProxy } from "./dist/proxy-server.js";
import { readFileSync } from "node:fs";

const auth = JSON.parse(readFileSync(process.env.HOME + "/.local/share/opencode/auth.json", "utf8"));
const accessToken = auth.cursor.access;

async function testModel(port, modelId) {
  console.log(`\n[test] === Testing model: "${modelId}" ===`);
  const response = await fetch(`http://localhost:${port}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: modelId,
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
  console.log(`[test] Output:\n${output}`);
}

const port = await startProxy(async () => accessToken);
console.log(`[test] Proxy on port ${port}`);

// Test with prefix (what OpenCode sends)
await testModel(port, "cursor/composer-2");

// Test without prefix (what Cursor API expects)
await testModel(port, "composer-2");

stopProxy();
console.log("[test] Done.");
process.exit(0);
