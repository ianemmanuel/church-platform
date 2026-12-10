import { defineConfig } from "eslint/config";
import globals from "globals";
import { baseConfig } from "./base.js";

/**
 * ESLint configuration for Node.js packages and the Express API.
 */
export const nodeConfig = defineConfig(baseConfig, {
  languageOptions: {
    globals: {
      ...globals.node,
    },
  },
  rules: {
    // Node services load configuration from their own environment at runtime
    // (validated in code); they are not started through Turborepo in production,
    // so Turborepo's env-hashing rule does not apply to them.
    "turbo/no-undeclared-env-vars": "off",
  },
});
