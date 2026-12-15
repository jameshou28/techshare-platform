"use client";

import { useState } from "react";
import { aliasFromName } from "@/lib/alias";

// The name input plus a live preview of the TechShare address it will get (lib/alias.ts).
export function NameField({ label, domain, defaultValue = "", className = "field", placeholder }: {
  label: string; domain: string; defaultValue?: string; className?: string; placeholder?: string;
}) {
  const [name, setName] = useState(defaultValue);
  const alias = aliasFromName(name);
  return (
    <label className="flex flex-col gap-1 font-semibold">
      {label}
      <input
        name="name" required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)}
        className={className} placeholder={placeholder} aria-describedby="address-preview"
      />
      <span id="address-preview" aria-live="polite" className="text-xs font-normal text-muted">
        {alias
          ? <>Your TechShare email will be <strong className="text-ink">{alias}@{domain}</strong>. If someone already has it, a number is added.</>
          : <>You&apos;ll get a TechShare email made from your first name, like <strong className="text-ink">jamie@{domain}</strong>.</>}
      </span>
    </label>
  );
}
