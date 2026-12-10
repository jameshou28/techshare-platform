const TONES: Record<string, string> = {
  gray: "bg-paper text-ink-2 ring-1 ring-ink/15",
  red: "bg-red-100 text-red-900",
  amber: "bg-amber-100 text-amber-900",
  green: "bg-sage-light text-ink",
  blue: "bg-blue-100 text-blue-900",
  purple: "bg-purple-100 text-purple-900",
};

export type Label = { id: string; name: string; color: string; restricted: boolean };

export function LabelChip({ label }: { label: Label }) {
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${TONES[label.color] ?? TONES.gray}`}>
      {label.restricted && (
        <>
          <span aria-hidden>🔒 </span>
          <span className="sr-only">Restricted: </span>
        </>
      )}
      {label.name}
    </span>
  );
}

export const COLORS = Object.keys(TONES);

const STATUS_TONES: Record<string, string> = {
  open: "bg-sage-light text-ink",
  waiting: "bg-amber-100 text-amber-900",
  done: "bg-paper text-muted",
};

export function StatusChip({ status }: { status: string }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-[0.7rem] font-bold tracking-wider uppercase ${STATUS_TONES[status] ?? STATUS_TONES.done}`}>
      {status}
    </span>
  );
}
