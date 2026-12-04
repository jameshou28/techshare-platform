"use client";

// Shows a timestamp in the viewer's own timezone (the server runs in UTC).
// short: inbox style. Today "7:01 AM", this year "Dec 3", older "12/3/25"; full date on hover.
export function LocalTime({ iso, short }: { iso: string; short?: boolean }) {
  const d = new Date(iso);
  const full = d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  let text = full;
  if (short) {
    const now = new Date();
    text =
      d.toDateString() === now.toDateString() ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
      : d.getFullYear() === now.getFullYear() ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
      : d.toLocaleDateString(undefined, { year: "2-digit", month: "numeric", day: "numeric" });
  }
  return (
    <time dateTime={iso} title={full} suppressHydrationWarning>
      {text}
    </time>
  );
}
