import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { signOut } from "@/app/login/actions";
import { NavLink } from "@/components/NavLink";

// Every page under here is per-user and auth-gated, so there is no static shell to show first.
export const instant = false;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMember();

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-ink bg-sage">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
          <Link href="/inbox" className="flex items-center gap-2 font-display text-lg font-bold">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.svg" alt="" width={28} height={28} />
            TechShare Outreach
          </Link>
          <nav className="flex items-center gap-5">
            <NavLink href="/inbox">Inbox</NavLink>
            <NavLink href="/contacts">Contacts</NavLink>
            {me.role === "admin" && <NavLink href="/admin/members">Members</NavLink>}
            {me.role === "admin" && <NavLink href="/admin/labels">Labels</NavLink>}
          </nav>
          <div className="ml-auto flex items-center gap-4 text-sm">
            <span className="hidden text-ink-2 sm:inline">{me.name || me.email}</span>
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
