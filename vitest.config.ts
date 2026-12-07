import { defineConfig } from "vitest/config";

// Unit tests for the web app and the server. Separate from vite.config.ts, whose root is web/.
export default defineConfig({
  test: {
    include: ["web/src/**/*.test.ts", "server/src/**/*.test.ts", "tools/**/*.test.ts"],
    environment: "node",
  },
});
