import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  // Build output: the static export (out/), Next's cache and test reports.
  globalIgnores([".next/**", "out/**", "coverage/**", "next-env.d.ts", "playwright-report/**", "test-results/**"]),
  // Playwright fixtures call `use()`, which the React hooks rule mistakes for a
  // hook. A test asks for `user` just to be signed in, without using it.
  {
    files: ["e2e/**"],
    rules: {
      "react-hooks/rules-of-hooks": "off",
      "@typescript-eslint/no-unused-vars": ["warn", { args: "none" }],
    },
  },
]);
