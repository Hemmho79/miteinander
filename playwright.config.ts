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
  // On the slower CI runners a test may run once more; the report lists it as flaky, not hidden.
  retries: process.env["CI"] ? 1 : 0,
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
  // Servers with the payment and Google stand-ins (M6, M8), differing only in the trial length:
  // 14 days (normal), 0 days (trial over at once) and 1 day (end reminder shows at once).
  webServer: [
    { port, trial: 14, dir: ".e2e-data" },
    { port: port + 1, trial: 0, dir: ".e2e-data-paid" },
    { port: port + 2, trial: 1, dir: ".e2e-data-reminder" },
    // M13: passkeys need a domain as relying party, an IP address is never one (F-01).
    { port: port + 3, trial: 14, dir: ".e2e-data-passkey", host: "localhost" },
  ].map((s: { port: number; trial: number; dir: string; host?: string }) => ({
    // Fresh data dir per run, so pairing tests never see old couples.
    command: `rm -rf ${s.dir} && node dist/server/index.js`,
    url: `http://127.0.0.1:${s.port}/api/health`,
    reuseExistingServer: false,
    env: { HOST: "127.0.0.1", PORT: String(s.port), DATA_DIR: s.dir, LOG_LEVEL: "warn", MT_PAYMENTS: "fake", MT_TRIAL_DAYS: String(s.trial), MT_GOOGLE: "fake", MT_PUSH: "fake", MT_PLAY: "fake", MT_SUPPORT_EMAIL: "hallo@example.org", MT_CONTENT: "all", PUBLIC_URL: `http://${s.host ?? "127.0.0.1"}:${s.port}` },
  })),
});
