import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { signOut } from "@/app/login/actions";
import { NavLink } from "@/components/NavLink";
import { supabaseServer } from "@/lib/supabase/server";

// Every page under here is per-user and auth-gated, so there is no static shell to show first.
// Pages render without a "Loading…" fallback on purpose: React holds a revealed fallback for at least 300ms
// (FALLBACK_THROTTLE_MS), which made every click wait ~300ms even when the data took 30ms. Without one, a click
// swaps straight to the new page as soon as it's ready.
export const instant = false;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMember();
  const isAdmin = me.role === "admin";
  // Admins: emails waiting for their OK. Members who need approval: their own waiting or sent-back ones (RLS).
  let waiting = 0;
  if (isAdmin || me.needs_approval) {
    let q = (await supabaseServer()).from("outbox").select("id", { count: "exact", head: true });
    if (isAdmin) q = q.in("status", ["pending", "sending"]);
    waiting = (await q).count ?? 0;
  }
  // Admins: people asking to join.
  const joining = isAdmin
    ? (await (await supabaseServer()).from("access_requests").select("id", { count: "exact", head: true }).eq("status", "pending")).count ?? 0
    : 0;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-ink bg-sage">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
          <Link href="/inbox" className="flex items-center gap-2 font-display text-lg font-bold">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.svg" alt="" width={28} height={28} />
            TechShare Outreach
          </Link>
          <nav className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <NavLink href="/inbox">Inbox</NavLink>
            <NavLink href="/contacts">Contacts</NavLink>
            {(isAdmin || me.needs_approval) && (
              <NavLink href="/outbox">
                {isAdmin ? "Approvals" : "Outbox"}
                {waiting > 0 && <span className="ml-1.5 rounded-full bg-ink px-1.5 py-0.5 text-[0.7rem] tracking-normal text-paper">{waiting}</span>}
              </NavLink>
            )}
            {isAdmin && (
        <NavLink href="/admin/members">
          Members
          {joining > 0 && <span className="ml-1.5 rounded-full bg-ink px-1.5 py-0.5 text-[0.7rem] tracking-normal text-paper">{joining}</span>}
        </NavLink>
      )}
            {isAdmin && <NavLink href="/admin/labels">Groups &amp; labels</NavLink>}
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <Link href="/settings" aria-label={`${me.name || me.email}, settings`} title="Settings" className="hover:underline">
              {me.name || me.email}
            </Link>
            <form action={signOut}>
              <button className="font-semibold underline underline-offset-4 hover:no-underline">Sign out</button>
            </form>
            <Link href="/compose" className="btn btn-primary">New email</Link>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-8">{children}</main>
      <footer className="bg-ink px-6 py-4 text-xs text-subtle">
        <div className="mx-auto flex max-w-7xl justify-between gap-4">
          <span>The TechShare Project · Uplifting Communities with STEM.</span>
          <span>501(c)(3) nonprofit organization</span>
        </div>
      </footer>
    </div>
  );
}
