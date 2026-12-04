import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { signOut } from "@/app/login/actions";

// Every page under here is per-user and auth-gated, so there is no static shell to show first.
export const instant = false;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMember();

  return (
    <div className="flex min-h-screen flex-col">
      <nav className="flex items-center gap-4 border-b px-6 py-3 text-sm">
        <span className="font-semibold">TechShare Outreach</span>
        <Link href="/inbox">Inbox</Link>
        <Link href="/contacts">Contacts</Link>
        {me.role === "admin" && <Link href="/admin/members">Members</Link>}
        {me.role === "admin" && <Link href="/admin/labels">Labels</Link>}
        <span className="ml-auto text-zinc-500">{me.email}</span>
        <form action={signOut}>
          <button className="underline">Sign out</button>
        </form>
      </nav>
      <main className="flex-1 p-6">{children}</main>
    </div>
  );
}
