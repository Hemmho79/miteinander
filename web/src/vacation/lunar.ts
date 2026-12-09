// New moons and the sun's longitude after Meeus, "Astronomical Algorithms" (ch. 25 and 49),
// accurate to a few minutes. Used for the Chinese New Year and Diwali (F-95), where the
// calendars built into browsers differ from the published dates in some years.

const RAD = Math.PI / 180;
const sin = (deg: number) => Math.sin(deg * RAD);
const UNIX_JD = 2440587.5;

/** Julian day → milliseconds since 1970 (UTC; the difference to TT, about a minute, is ignored). */
export const jdToMs = (jd: number) => (jd - UNIX_JD) * 86_400_000;
export const msToJd = (ms: number) => ms / 86_400_000 + UNIX_JD;

/** Julian day of the mean new moon number k (k = 0: 6 January 2000), with the main corrections. */
export function newMoon(k: number): number {
  const T = k / 1236.85;
  const jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T ** 2 - 0.00000015 * T ** 3 + 0.00000000073 * T ** 4;
  const E = 1 - 0.002516 * T - 0.0000074 * T ** 2;
  const M = 2.5534 + 29.1053567 * k - 0.0000014 * T ** 2 - 0.00000011 * T ** 3;
  const Mp = 201.5643 + 385.81693528 * k + 0.0107582 * T ** 2 + 0.00001238 * T ** 3 - 0.000000058 * T ** 4;
  const F = 160.7108 + 390.67050284 * k - 0.0016118 * T ** 2 - 0.00000227 * T ** 3 + 0.000000011 * T ** 4;
  const O = 124.7746 - 1.56375588 * k + 0.0020672 * T ** 2 + 0.00000215 * T ** 3;
  const c =
    -0.4072 * sin(Mp) +
    0.17241 * E * sin(M) +
    0.01608 * sin(2 * Mp) +
    0.01039 * sin(2 * F) +
    0.00739 * E * sin(Mp - M) -
    0.00514 * E * sin(Mp + M) +
    0.00208 * E * E * sin(2 * M) -
    0.00111 * sin(Mp - 2 * F) -
    0.00057 * sin(Mp + 2 * F) +
    0.00056 * E * sin(2 * Mp + M) -
    0.00042 * sin(3 * Mp) +
    0.00042 * E * sin(M + 2 * F) +
    0.00038 * E * sin(M - 2 * F) -
    0.00024 * E * sin(2 * Mp - M) -
    0.00017 * sin(O) -
    0.00007 * sin(Mp + 2 * M) +
    0.00004 * sin(2 * Mp - 2 * F) +
    0.00004 * sin(3 * M) +
    0.00004 * sin(Mp + M - 2 * F) +
    0.00003 * sin(2 * Mp + 2 * F) -
    0.00003 * sin(Mp + M + 2 * F) +
    0.00003 * sin(Mp - M + 2 * F) -
    0.00002 * sin(Mp - M - 2 * F) -
    0.00002 * sin(3 * Mp + M) +
    0.00002 * sin(4 * Mp);
  return jde + c;
}

/** New moons (Julian days) between two Julian days. */
export function newMoonsBetween(fromJd: number, toJd: number): number[] {
  const out: number[] = [];
  let k = Math.floor((fromJd - 2451550.09766) / 29.530588861) - 1;
  for (;;) {
    const jd = newMoon(k++);
    if (jd > toJd) return out;
    if (jd >= fromJd) out.push(jd);
  }
}

/** Apparent geocentric longitude of the sun in degrees (0 … 360). */
export function sunLongitude(jd: number): number {
  const T = (jd - 2451545) / 36525;
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
  const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * sin(M) + (0.019993 - 0.000101 * T) * sin(2 * M) + 0.000289 * sin(3 * M);
  const lon = L0 + C - 0.00569 - 0.00478 * sin(125.04 - 1934.136 * T);
  return ((lon % 360) + 360) % 360;
}

/** The moment (Julian day) the sun reaches a longitude, searched after a start day. */
export function sunReaches(target: number, afterJd: number): number {
  const diff = (jd: number) => ((sunLongitude(jd) - target + 540) % 360) - 180;
  let lo = afterJd;
  // The sun moves about one degree a day; step to the first sign change.
  while (diff(lo) >= 0) lo -= 1;
  let hi = lo;
  while (diff(hi) < 0) hi += 1;
  lo = hi - 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (diff(mid) < 0) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** Date "YYYY-MM-DD" of a moment in a fixed time zone offset (hours). */
export function localDate(jd: number, offsetHours: number): string {
  return new Date(jdToMs(jd) + offsetHours * 3_600_000).toISOString().slice(0, 10);
}

/** Local time of day in hours (0 … 24) of a moment in a fixed offset. */
export function localHour(jd: number, offsetHours: number): number {
  const d = new Date(jdToMs(jd) + offsetHours * 3_600_000);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
}

const jdOf = (day: string) => msToJd(Date.parse(`${day}T00:00:00Z`));

/**
 * Chinese New Year: the new moon (China time, UTC+8) between 21 January and 20 February. If two
 * fall in that span, the one that starts the month holding the solar term "Rain Water" (sun at
 * 330°). The span alone also covers the special case 2033/34, where the solar-term rule gives
 * a month too early.
 */
export function chineseNewYear(year: number): string {
  const moons = newMoonsBetween(jdOf(`${year}-01-19`), jdOf(`${year}-02-22`))
    .map((m) => localDate(m, 8))
    .filter((d) => d >= `${year}-01-21` && d <= `${year}-02-20`);
  // The span is longer than a lunar month, so it always holds a new moon.
  const first = moons[0]!;
  if (moons.length < 2) return first;
  const rainDay = localDate(sunReaches(330, jdOf(`${year}-02-10`)), 8);
  return moons.filter((d) => d <= rainDay).pop() ?? first;
}

/** Lahiri ayanamsa in degrees, linear (good to about a minute of arc around 2000 to 2100). */
const ayanamsa = (jd: number) => 23.853 + ((jd - 2451545) / 365.25) * 0.013969;

/**
 * Diwali (Lakshmi Puja, New Delhi): the new-moon day (Amavasya) that ends the lunar month
 * holding the sun's entry into sidereal Libra (Tula Sankranti). The puja falls in the early
 * evening: if the new moon comes after about 18:40 Indian time, that day; otherwise the day
 * before, whose evening lies in the Amavasya.
 */
export function diwali(year: number): string {
  const start = jdOf(`${year}-10-05`);
  let tula = sunReaches(180 + ayanamsa(start), start);
  // One correction step for the ayanamsa at the actual moment.
  tula = sunReaches(180 + ayanamsa(tula), tula - 2);
  // A lunar month is shorter than 31 days, so a new moon follows within that span.
  const nm = newMoonsBetween(tula, tula + 31)[0]!;
  const ist = 5.5;
  return localHour(nm, ist) >= 18 + 40 / 60 ? localDate(nm, ist) : localDate(nm - 1, ist);
}
