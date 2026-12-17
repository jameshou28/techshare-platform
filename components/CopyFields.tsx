// Cc and Bcc boxes for compose and reply, folded away until needed (open when something is already filled in).
// Plain server component: <details> does the toggle.
export function CopyFields({ alsoTo = false, cc = "" }: { alsoTo?: boolean; cc?: string }) {
  return (
    <details open={!!cc} className="text-sm">
      <summary className="cursor-pointer font-semibold text-sage-dark">{alsoTo ? "Add people (To, Cc, Bcc)" : "Cc / Bcc"}</summary>
      <div className="mt-2 flex flex-col gap-3">
        {alsoTo && (
          <label className="flex flex-col gap-1 font-semibold">
            Also to
            <input name="alsoTo" type="email" multiple className="field" autoComplete="off" />
          </label>
        )}
        <label className="flex flex-col gap-1 font-semibold">
          Cc
          <input name="cc" type="email" multiple defaultValue={cc} className="field" autoComplete="off" />
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Bcc
          <input name="bcc" type="email" multiple className="field" autoComplete="off" />
          <span className="text-xs font-normal text-muted">Bcc&apos;d people get a copy but aren&apos;t shown to the others.</span>
        </label>
      </div>
    </details>
  );
}
