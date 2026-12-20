// Important days (M27, F-104): when a yearly day comes next. Shared by server and app.

/** The next date on or after `today` for a yearly day ("MM-DD" or "YYYY-MM-DD"); 29 February falls on 28 February in other years. */
export function nextOccurrence(date: string, today: string): string {
  const md = date.slice(-5);
  const y = Number(today.slice(0, 4));
  const at = (year: number) => {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return `${year}-${md === "02-29" && !leap ? "02-28" : md}`;
  };
  const thisYear = at(y);
  return thisYear >= today ? thisYear : at(y + 1);
}

/** Whole days from `a` to `b` (YYYY-MM-DD). */
export function daysUntil(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** The how-many-th time a day with a year comes round on `on`; null without a year. */
export function yearsSince(date: string, on: string): number | null {
  return date.length === 10 ? Number(on.slice(0, 4)) - Number(date.slice(0, 4)) : null;
}
