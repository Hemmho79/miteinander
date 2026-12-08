// ICS export of the vacation plan (F-88.8). The download itself needs paid Plus (M11); the file
// content is tested here, independent of who may download it.
import { describe, expect, it } from "vitest";
import { toIcs } from "./ics";

describe("toIcs", () => {
  it("writes one all-day event per range, end exclusive, escaped title, CRLF lines", () => {
    const ics = toIcs([{ from: "2027-08-09", to: "2027-08-13", title: "Gemeinsamer Urlaub; Sommer, endlich" }], new Date("2026-12-07T10:00:00Z"));
    expect(ics).toContain("SUMMARY:Gemeinsamer Urlaub\\; Sommer\\, endlich");
    expect(ics).toContain("DTSTART;VALUE=DATE:20270809");
    expect(ics).toContain("DTEND;VALUE=DATE:20270814");
    expect(ics).toContain("DTSTAMP:20261207T100000Z");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.split("\r\n").every((l) => !l.includes("\n"))).toBe(true);
  });
});
