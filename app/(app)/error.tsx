"use client"; // error boundaries must be Client Components

import Link from "next/link";

// Shown when a page fails to load or a form's save throws (lib/supabase/server.ts check()).
// Next 16 passes `retry`, which re-renders the page.
export default function AppError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="card flex max-w-xl flex-col gap-3 p-6">
      <p className="eyebrow">Something went wrong</p>
      <h1 className="font-display text-2xl font-bold">That didn&apos;t work</h1>
      <p className="text-sm text-muted">
        If you were saving something, it may not have saved. Try again, and tell an admin if it keeps happening.
      </p>
      <div className="flex items-center gap-4">
        <button onClick={retry} className="btn btn-primary">Try again</button>
        <Link href="/inbox" className="font-semibold text-sage-dark hover:underline">Back to the inbox</Link>
      </div>
    </div>
  );
}
