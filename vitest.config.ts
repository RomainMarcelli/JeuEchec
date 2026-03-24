import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    globals: false,
    restoreMocks: true,
    clearMocks: true
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, ".")
    }
  }
});
