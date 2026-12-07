// ICS export (RFC 5545): one all-day event per range. Built on the device.
export function toIcs(events: { from: string; to: string; title: string }[], stamp = new Date()): string {
  const d = (s: string) => s.replaceAll("-", "");
  const next = (s: string) => {
    const t = new Date(`${s}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + 1);
    return t.toISOString().slice(0, 10);
  };
  const esc = (s: string) => s.replace(/[\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");
  const now = stamp.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//miteinander//vacation//DE", "CALSCALE:GREGORIAN"];
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${d(e.from)}-${d(e.to)}-${Math.random().toString(36).slice(2)}@miteinander`,
      `DTSTAMP:${now}`,
      `DTSTART;VALUE=DATE:${d(e.from)}`,
      `DTEND;VALUE=DATE:${d(next(e.to))}`,
      `SUMMARY:${esc(e.title)}`,
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
