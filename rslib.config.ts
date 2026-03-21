import { defineConfig } from "@rslib/core";

import { sharedOutput } from "./rsbuild.config.js";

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
      syntax: "es2022",
      dts: true,
      output: {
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
