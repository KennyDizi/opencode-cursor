// h2-bridge.mjs runs as a Node.js child process with node:http2 —
// must NOT be bundled (Bun's node:http2 impl breaks against Cursor's API).
const sharedOutput = {
  target: "node",
  cleanDistPath: true,
  sourceMap: false,
  copy: [
    {
      from: "./src/h2-bridge.mjs",
      to: "./h2-bridge.mjs",
    },
  ],
};

export { sharedOutput };
