"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

// Re-fetches the page's data from the server without a full reload (new mail arrives by webhook, not live).
export function RefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" onClick={() => start(() => router.refresh())} disabled={pending} className="btn btn-secondary">
      {pending ? "Refreshing…" : "Refresh"}
    </button>
  );
}
