import { defineConfig } from "@rslib/core";

import { sharedOutput } from "./rsbuild.config.js";

// Self-contained bundled build for file:// plugin loading.
// Inlines @bufbuild/protobuf so users don't need node_modules.
// @opencode-ai/plugin stays external (it's the host runtime).
export default defineConfig({
  output: { ...sharedOutput, target: sharedOutput.target as "node" },
  source: {
    entry: {
      index: "./src/cursor-plugin.ts",
    },
    tsconfigPath: "./tsconfig.json",
  },
  lib: [
    {
      format: "esm",
      syntax: "es2024",
      autoExternal: {
        dependencies: false,
        peerDependencies: true,
      },
      output: {
        externals: ["@opencode-ai/plugin"],
        distPath: {
          root: "./dist",
        },
        filename: {
          js: "cursor-plugin.js",
        },
      },
    },
  ],
});
