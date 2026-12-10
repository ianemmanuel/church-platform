import { defineConfig } from "eslint/config";
import pluginReactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import { baseConfig } from "./base.js";

/**
 * ESLint configuration for React component libraries (packages/ui).
 */
export const reactLibraryConfig = defineConfig(
  baseConfig,
  pluginReactHooks.configs.flat.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
  },
);
