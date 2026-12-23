import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.turbo/**",
      "**/coverage/**",
      "**/playwright-report/**",
      "**/test-results/**",
      "docs/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
      "no-warning-comments": [
        "error",
        { terms: ["todo", "fixme", "hack", "xxx"], location: "start" },
      ],
    },
  },
  // Cổng kiến trúc 1: packages/game-core phải 100% pure TS, không I/O hay DOM
  {
    files: ["packages/game-core/**/*.ts", "**/packages/game-core/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*"],
              message:
                "packages/game-core must remain 100% pure TypeScript with no Node.js built-ins.",
            },
          ],
          paths: [
            "fs",
            "path",
            "crypto",
            "http",
            "https",
            "os",
            "child_process",
            "worker_threads",
            "fastify",
            "socket.io",
            "pg",
            "drizzle-orm",
            "react",
            "react-dom",
          ],
        },
      ],
    },
  },
  // Cổng kiến trúc 2: rules-engine chỉ phụ thuộc RelicPluginHooks ở contracts, cấm import relic-system
  {
    files: [
      "packages/game-core/src/rules-engine/**/*.ts",
      "**/packages/game-core/src/rules-engine/**/*.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*", "../relic-system", "../relic-system/*", "**/relic-system/**"],
              message:
                "rules-engine must depend only on RelicPluginHooks in contracts, never import relic-system directly.",
            },
          ],
          paths: [
            "fs",
            "path",
            "crypto",
            "http",
            "https",
            "os",
            "child_process",
            "worker_threads",
            "fastify",
            "socket.io",
            "pg",
            "drizzle-orm",
            "react",
            "react-dom",
          ],
        },
      ],
    },
  },
  // Cổng kiến trúc 3: apps/web không được import từ apps/server
  {
    files: ["apps/web/**/*.{ts,tsx}", "**/apps/web/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@diplomacy-chess/server", "@diplomacy-chess/server/*", "**/apps/server/**"],
              message: "apps/web must never import from @diplomacy-chess/server.",
            },
          ],
        },
      ],
    },
  },
);
