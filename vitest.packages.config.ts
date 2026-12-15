import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  root: import.meta.dirname,
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "."),
    },
  },
  test: {
    environment: "node",
    globals: true,
    include: [
      "packages/**/tests/**/*.test.ts",
      "services/**/tests/**/*.test.ts",
      "infra/**/tests/**/*.test.ts",
    ],
    exclude: ["**/node_modules/**", "**/.next/**", "**/drizzle/**"],
    fileParallelism: false,
  },
});
