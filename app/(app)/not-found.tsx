import Link from "next/link";

// notFound() from a thread or contact page. Restricted labels hide threads through RLS, so
// "doesn't exist" and "not shared with you" look the same here on purpose.
export default function NotFound() {
  return (
    <div className="card flex max-w-xl flex-col gap-3 p-6">
      <p className="eyebrow">Not found</p>
      <h1 className="font-display text-2xl font-bold">Nothing here</h1>
      <p className="text-sm text-muted">It doesn&apos;t exist, or it isn&apos;t shared with you. Ask an admin if you think you should see it.</p>
      <Link href="/inbox" className="self-start font-semibold text-sage-dark hover:underline">Back to the inbox</Link>
    </div>
  );
}
