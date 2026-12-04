"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Header nav link, underlined when its section is open.
export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const on = usePathname().startsWith(href);
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={`border-b-2 py-1 text-[0.85rem] font-bold tracking-[0.12em] uppercase ${on ? "border-ink" : "border-transparent hover:border-ink/40"}`}
    >
      {children}
    </Link>
  );
}
