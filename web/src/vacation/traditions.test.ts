import { describe, expect, it } from "vitest";
import { chineseNewYear, diwali } from "./lunar";
import { orthodoxEaster, traditionDays, TRADITIONS } from "./traditions";

const days = (from: string, to: string) => {
  const m = traditionDays(TRADITIONS, from, to);
  const out: Record<string, string[]> = {};
  for (const [d, l] of [...m.entries()].sort()) for (const t of l) (out[t] ??= []).push(d);
  return out;
};

describe("feast days of further traditions (F-95)", () => {
  it("computes the known dates of 2025 to 2027", () => {
    const y = days("2025-01-01", "2027-12-31");
    expect(y.lunarNewYear).toEqual(["2025-01-29", "2026-02-17", "2027-02-06"]);
    expect(y.pesach).toEqual(["2025-04-13", "2026-04-02", "2027-04-22"]);
    expect(y.roshHashana).toEqual(["2025-09-23", "2026-09-12", "2027-10-02"]);
    expect(y.yomKippur).toEqual(["2025-10-02", "2026-09-21", "2027-10-11"]);
    expect(y.hanukkah).toEqual(["2025-12-15", "2026-12-05", "2027-12-25"]);
    expect(y.ramadan).toEqual(["2025-03-01", "2026-02-18", "2027-02-08"]);
    expect(y.eidFitr).toEqual(["2025-03-30", "2026-03-20", "2027-03-09"]);
    expect(y.eidAdha).toEqual(["2025-06-06", "2026-05-27", "2027-05-16"]);
    expect(y.diwali).toEqual(["2025-10-20", "2026-11-08", "2027-10-29"]);
    expect(y.orthodoxEaster).toEqual(["2025-04-20", "2026-04-12", "2027-05-02"]);
  });

  it("Chinese New Year and Diwali match the published dates", () => {
    const cny = ["2024-02-10", "2025-01-29", "2026-02-17", "2027-02-06", "2028-01-26", "2029-02-13", "2030-02-03", "2031-01-23", "2032-02-11", "2033-01-31", "2034-02-19"];
    const diw = ["2019-10-27", "2020-11-14", "2021-11-04", "2022-10-24", "2023-11-12", "2024-10-31", "2025-10-20", "2026-11-08", "2027-10-29", "2028-10-17", "2029-11-05", "2030-10-26"];
    for (const d of cny) expect(chineseNewYear(Number(d.slice(0, 4)))).toBe(d);
    for (const d of diw) expect(diwali(Number(d.slice(0, 4)))).toBe(d);
  });

  it("Orthodox Easter matches known years", () => {
    expect(orthodoxEaster(2024)).toBe("2024-05-05");
    expect(orthodoxEaster(2030)).toBe("2030-04-28");
  });

  it("shows only the chosen traditions and only within the range", () => {
    const m = traditionDays(["diwali"], "2026-11-01", "2026-11-30");
    expect([...m.entries()]).toEqual([["2026-11-08", ["diwali"]]]);
    expect(traditionDays([], "2026-01-01", "2026-12-31").size).toBe(0);
    expect(traditionDays(["diwali"], "2026-11-09", "2026-11-30").size).toBe(0);
  });
});
