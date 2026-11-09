// @ts-check
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

// FR-005, FR-011: all network goes through src/scan/http-client.ts, and the CLI never writes files.
const noNetworkOrWrites = {
  "no-restricted-globals": [
    "error",
    { name: "fetch", message: "Use src/scan/http-client.ts (FR-005, FR-006)." },
  ],
  "no-restricted-imports": [
    "error",
    {
      paths: [
        { name: "node:fs", message: "The CLI never touches the file system (FR-011)." },
        { name: "fs", message: "The CLI never touches the file system (FR-011)." },
        { name: "node:fs/promises", message: "The CLI never touches the file system (FR-011)." },
        { name: "node:child_process", message: "The CLI never spawns processes." },
      ],
    },
  ],
};

export default defineConfig(
  { ignores: ["dist/", "node_modules/", "coverage/", ".specify/", ".claude/", "specs/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: globals.node } },
  {
    // Test-only preload hooks for NODE_OPTIONS=--require, which must be CommonJS.
    files: ["tests/**/*.cjs"],
    languageOptions: { sourceType: "commonjs" },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  { files: ["src/**/*.ts"], rules: noNetworkOrWrites },
  {
    files: ["src/**/*.ts"],
    ignores: ["src/scan/http-client.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "node:fs", message: "The CLI never touches the file system (FR-011)." },
            { name: "fs", message: "The CLI never touches the file system (FR-011)." },
            {
              name: "node:fs/promises",
              message: "The CLI never touches the file system (FR-011).",
            },
            { name: "node:child_process", message: "The CLI never spawns processes." },
            { name: "node:http", message: "Use src/scan/http-client.ts (FR-006)." },
            { name: "node:https", message: "Use src/scan/http-client.ts (FR-006)." },
            { name: "node:net", message: "Use src/scan/http-client.ts (FR-006)." },
            { name: "node:tls", message: "Use src/scan/http-client.ts (FR-006)." },
          ],
        },
      ],
    },
  },
);
