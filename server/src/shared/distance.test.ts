// M13: distance mode logic (F-21).
import { describe, expect, it } from "vitest";
import { countdown, hourDifference, sharedWindows, validDate, validTimeZone, zonedToUtc } from "./distance.js";

const H = 3_600_000;

describe("distance mode (F-21)", () => {
  it("converts wall-clock times across time zones and daylight saving", () => {
    expect(new Date(zonedToUtc("2026-12-07", "18:00", "Europe/Berlin")).toISOString()).toBe("2026-12-07T17:00:00.000Z");
    expect(new Date(zonedToUtc("2027-07-01", "18:00", "Europe/Berlin")).toISOString()).toBe("2027-07-01T16:00:00.000Z");
    expect(new Date(zonedToUtc("2026-12-07", "09:30", "Asia/Kolkata")).toISOString()).toBe("2026-12-07T04:00:00.000Z");
    expect(new Date(zonedToUtc("2026-12-07", "12:00", "America/New_York")).toISOString()).toBe("2026-12-07T17:00:00.000Z");
    expect(hourDifference("Europe/Berlin", "America/New_York", Date.UTC(2026, 11, 7))).toBe(-6);
    expect(hourDifference("Europe/Berlin", "Asia/Kolkata", Date.UTC(2026, 11, 7))).toBe(4.5);
  });

  it("validates time zones and dates", () => {
    expect(validTimeZone("Europe/Berlin")).toBe(true);
    expect(validTimeZone("Mars/Olympus")).toBe(false);
    expect(validTimeZone("x; drop")).toBe(false);
    expect(validDate("2027-02-29")).toBe(false);
    expect(validDate("2028-02-29")).toBe(true);
  });

  it("counts down in calendar days of the meeting's time zone", () => {
    const now = Date.UTC(2026, 11, 7, 10, 0); // 11:00 in Berlin
    expect(countdown({ date: "2026-12-24", tz: "Europe/Berlin" }, now)).toMatchObject({ past: false, today: false, days: 17 });
    expect(countdown({ date: "2026-12-08", tz: "Europe/Berlin" }, now)).toMatchObject({ days: 1 });
    expect(countdown({ date: "2026-12-07", time: "15:30", tz: "Europe/Berlin" }, now)).toEqual({ past: false, today: true, days: 0, hours: 4 });
    expect(countdown({ date: "2026-12-07", tz: "Europe/Berlin" }, now)).toMatchObject({ today: true, past: false });
    expect(countdown({ date: "2026-12-06", tz: "Europe/Berlin" }, now)).toMatchObject({ past: true });
    expect(countdown({ date: "2026-12-07", time: "09:00", tz: "Europe/Berlin" }, now)).toMatchObject({ past: true });
  });

  it("finds the hours when both are reachable", () => {
    const now = Date.UTC(2026, 11, 7, 6, 0);
    // Berlin 18–22 is 17–21 UTC; New York 12–16 is 17–21 UTC: the whole evening fits.
    const w = sharedWindows({ tz: "Europe/Berlin", from: "18:00", to: "22:00" }, { tz: "America/New_York", from: "12:00", to: "16:00" }, now);
    expect(w).toEqual([{ start: Date.UTC(2026, 11, 7, 17), end: Date.UTC(2026, 11, 7, 21) }]);
    // Partly: Berlin 20–23 (19–22 UTC) and New York 15–23 (20–04 UTC).
    const p = sharedWindows({ tz: "Europe/Berlin", from: "20:00", to: "23:00" }, { tz: "America/New_York", from: "15:00", to: "23:00" }, now);
    expect(p).toEqual([{ start: Date.UTC(2026, 11, 7, 20), end: Date.UTC(2026, 11, 7, 22) }]);
    // Past midnight: Tokyo 22–01 (13–16 UTC) and Berlin 14–17 (13–16 UTC).
    const m = sharedWindows({ tz: "Asia/Tokyo", from: "22:00", to: "01:00" }, { tz: "Europe/Berlin", from: "14:00", to: "17:00" }, now);
    expect(m).toEqual([{ start: Date.UTC(2026, 11, 7, 13), end: Date.UTC(2026, 11, 7, 16) }]);
    // No overlap at all.
    expect(sharedWindows({ tz: "Europe/Berlin", from: "07:00", to: "09:00" }, { tz: "Asia/Tokyo", from: "20:00", to: "23:00" }, now)).toEqual([]);
    // A window already running starts now, and the next 24 hours are the limit.
    const r = sharedWindows({ tz: "UTC", from: "05:00", to: "08:00" }, { tz: "UTC", from: "00:00", to: "23:59" }, now);
    expect(r[0]).toEqual({ start: now, end: now + 2 * H });
    expect(r[r.length - 1]!.end).toBeLessThanOrEqual(now + 24 * H);
  });
});
