/**
 * BrassLock: ESLint config.
 *
 * Recommended JavaScript and TypeScript rules, with Prettier handling formatting.
 */

import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";
import prettier from "eslint-config-prettier";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "public/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,js,mjs}"],
    // Node globals for tests, scripts, and config files. Browser globals only for the site (src/).
    languageOptions: { globals: globals.node },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  { files: ["src/**/*.ts"], languageOptions: { globals: globals.browser } },
  prettier,
);
