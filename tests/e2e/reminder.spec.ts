// M9: daily reminder (F-12, N-11) with the push stand-in (MT_PUSH=fake). The browser's push
// service is replaced in the page, because the test machine reaches no real one.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

/** A push service stand-in: permission granted, subscribe returns an endpoint the fake server accepts. */
async function fakePush(p: Page, id: string) {
  await p.addInitScript((endpoint) => {
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    Notification.requestPermission = async () => "granted";
    let sub: { endpoint: string; unsubscribe: () => Promise<boolean> } | null = null;
    PushManager.prototype.subscribe = async function () {
      sub = { endpoint, unsubscribe: async () => ((sub = null), true) };
      return sub as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async () => sub as unknown as PushSubscription;
  }, `https://push.invalid/e2e/${id}`);
  await p.reload();
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

test("turn on, allow this device, get one push at the time, quiet mode, turn off (F-12)", async ({ browser }) => {
  const { a } = await pairedCouple(browser);
  const id = Math.random().toString(36).slice(2);
  await fakePush(a, id);
  await a.goto("/more");
  const card = a.locator(".card", { has: a.getByRole("heading", { name: "Tägliche Erinnerung" }) });
  // While the reminder is off, the device part stays hidden.
  await expect(card.getByText("Dieses Gerät", { exact: true })).toHaveCount(0);
  await card.getByLabel("Erinnerung einschalten").check();
  // Now, in the device's zone: the reminder is due at once.
  await card.getByLabel("Uhrzeit").fill(hhmm(new Date()));
  await card.getByLabel(/Stiller Modus/).check();
  await card.getByRole("button", { name: "Speichern" }).click();
  await expect(card.getByText("Gespeichert.")).toBeVisible();
  await expect(card.getByText("Dieses Gerät bekommt keine Benachrichtigungen.", { exact: false })).toBeVisible();
  await expect(card.getByText(/über den Push-Dienst deines Browsers/)).toBeVisible();
  await card.getByRole("button", { name: "Benachrichtigungen auf diesem Gerät erlauben" }).click();
  await expect(card.getByText("Dieses Gerät bekommt die Erinnerung als Benachrichtigung.")).toBeVisible();
  await axe(a);

  // The text for the notification is on the device, with the quiet flag; nothing comes from the server.
  const text = await a.evaluate(async () => (await (await caches.open("mt-push")).match("/push-text"))?.json());
  expect(text).toEqual({ title: "Eure Frage wartet", body: "Nimm dir einen Moment für die Frage von heute.", silent: true, icon: "/icons/icon-192.png" });

  const tick = async () => (await a.request.post("/api/push/fake-tick")).json() as Promise<{ endpoints: string[] }>;
  const mine = (r: { endpoints: string[] }) => r.endpoints.filter((e) => e.endsWith(id));
  expect(mine(await tick())).toEqual([`https://push.invalid/e2e/${id}`]);
  expect(mine(await tick())).toEqual([]); // once a day

  // The in-app hint on "Heute" (N-11) until the answer is there.
  await a.goto("/");
  await expect(a.getByRole("heading", { name: "Eure Frage wartet" })).toBeVisible();
  await axe(a);

  await a.goto("/more");
  await card.getByRole("button", { name: "Auf diesem Gerät ausschalten" }).click();
  await expect(card.getByText("Dieses Gerät bekommt keine Benachrichtigungen.", { exact: false })).toBeVisible();
  await card.getByLabel("Erinnerung einschalten").uncheck();
  await card.getByRole("button", { name: "Speichern" }).click();
  await a.goto("/");
  await expect(a.getByRole("heading", { name: "Heute", level: 1 })).toBeVisible();
  await expect(a.getByRole("heading", { name: "Eure Frage wartet" })).toHaveCount(0);
});

test("the other person's reminder is their own; the partner sees nothing of it", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/more");
  const card = a.locator(".card", { has: a.getByRole("heading", { name: "Tägliche Erinnerung" }) });
  await card.getByLabel("Erinnerung einschalten").check();
  await card.getByLabel("Uhrzeit").fill("07:15");
  await card.getByRole("button", { name: "Speichern" }).click();
  await expect(card.getByText("Gespeichert.")).toBeVisible();
  await b.goto("/more");
  const bc = b.locator(".card", { has: b.getByRole("heading", { name: "Tägliche Erinnerung" }) });
  await expect(bc.getByLabel("Erinnerung einschalten")).not.toBeChecked();
  await expect(bc.getByText("07:15")).toHaveCount(0);
});
