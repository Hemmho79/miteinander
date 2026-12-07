import { defineConfig } from "@playwright/test";

// Test sizes from the design review (A-24). Approximations: the real devices decide.
const sizes = {
  desktop: { width: 1280, height: 800 },
  "desktop-min": { width: 1024, height: 768 },
  phone: { width: 412, height: 915 }, // Nothing Phone 3 (approx.)
  "iphone-old": { width: 375, height: 667 }, // model still to be decided
  tablet: { width: 820, height: 1180 }, // model still to be decided
};

const port = 3198;

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    launchOptions: {
      ...(process.env["CHROMIUM_PATH"] ? { executablePath: process.env["CHROMIUM_PATH"] } : {}),
      // Simulated microphone for the voice note tests (F-11).
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    },
    permissions: ["microphone"],
    trace: "off",
  },
  projects: Object.entries(sizes).map(([name, viewport]) => ({ name, use: { viewport } })),
  webServer: {
    // Fresh data dir per run, so pairing tests never see old couples.
    command: "rm -rf .e2e-data && node dist/server/index.js",
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    env: { HOST: "127.0.0.1", PORT: String(port), DATA_DIR: ".e2e-data", LOG_LEVEL: "warn" },
  },
});
