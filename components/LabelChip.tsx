const TONES: Record<string, string> = {
  gray: "bg-zinc-100 text-zinc-800",
  red: "bg-red-100 text-red-900",
  amber: "bg-amber-100 text-amber-900",
  green: "bg-green-100 text-green-900",
  blue: "bg-blue-100 text-blue-900",
  purple: "bg-purple-100 text-purple-900",
};

export type Label = { id: string; name: string; color: string; restricted: boolean };

export function LabelChip({ label }: { label: Label }) {
  return (
    <span className={`rounded px-1.5 py-0.5 text-xs ${TONES[label.color] ?? TONES.gray}`}>
      {label.restricted && <span aria-label="restricted">🔒 </span>}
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
