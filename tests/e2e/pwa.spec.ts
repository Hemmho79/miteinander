// M9 (A-06, A-11): installability as Chrome checks it, offline start, and a network capture
// of a whole run on two devices: no request leaves our own server.
import { expect, test } from "@playwright/test";
import { answerToday, onboard, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "checked on two sizes"));

test("Chrome reports no installability errors; the manifest has what stores and browsers need (A-06)", async ({ page, request }) => {
  await page.goto("/");
  await page.evaluate(async () => navigator.serviceWorker.ready);
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = (await cdp.send("Page.getInstallabilityErrors")) as { installabilityErrors: { errorId: string }[] };
  // Playwright contexts are always private windows, where Chrome never offers installing.
  expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== "in-incognito")).toEqual([]);

  const manifest = (await (await request.get("/manifest.webmanifest")).json()) as Record<string, unknown> & { icons: { sizes: string; purpose?: string; type: string }[] };
  expect(manifest).toMatchObject({ id: "/", name: "miteinander", short_name: "miteinander", start_url: "/", scope: "/", display: "standalone" });
  for (const size of ["192x192", "512x512"]) expect(manifest.icons.some((i) => i.sizes === size && i.type === "image/png")).toBe(true);
  expect(manifest.icons.some((i) => i.purpose === "maskable")).toBe(true);
  expect(manifest["prefer_related_applications"]).not.toBe(true);
  // The worker carries the reminder handler (F-12).
  expect(await (await request.get("/sw.js")).text()).toContain("push-sw.js");
});

test("starts offline from the device after the first visit", async ({ page, context }) => {
  await onboard(page);
  await page.evaluate(async () => navigator.serviceWorker.ready);
  await page.reload(); // now controlled by the worker
  await context.setOffline(true);
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Hauptnavigation" })).toBeVisible();
  await page.goto("/review");
  await expect(page.getByRole("heading", { level: 1, name: "Rückblick" })).toBeVisible();
  await context.setOffline(false);
});

test("network capture of a whole run: every request goes to our own server (A-11, N-02)", async ({ browser }) => {
  test.setTimeout(120_000);
  const seen = new Map<string, number>();
  const record = (url: string) => {
    const host = new URL(url).host;
    seen.set(host, (seen.get(host) ?? 0) + 1);
  };
  const { a, b } = await pairedCouple(browser);
  for (const p of [a, b]) {
    p.on("request", (r) => record(r.url()));
    p.on("websocket", (w) => record(w.url()));
  }
  // Solo device too.
  const soloCtx = await browser.newContext({ locale: "de-DE" });
  const solo = await soloCtx.newPage();
  solo.on("request", (r) => record(r.url()));
  await onboard(solo);
  for (const path of ["/question", "/review", "/plan", "/more", "/shared", "/help", "/export", "/privacy"]) await solo.goto(path);

  await a.goto("/question");
  await answerToday(a, "Mitschnitt");
  await b.goto("/question");
  await answerToday(b, "Mitschnitt");
  for (const path of ["/", "/review", "/plan", "/more", "/plus", "/profile", "/shared", "/help", "/export", "/unpair", "/privacy"]) {
    await a.goto(path);
    // The live channel (server-sent events) keeps the page from going idle: wait for the page itself.
    await expect(a.getByRole("heading", { level: 1 })).toBeVisible();
    await a.waitForTimeout(300);
  }
  await soloCtx.close();
  const hosts = [...seen.keys()];
  expect(hosts.length).toBeGreaterThan(0);
  expect(hosts.filter((h) => h !== new URL(a.url()).host)).toEqual([]);
});
