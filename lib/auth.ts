import { redirect } from "next/navigation";
import { cache } from "react";
import { supabaseServer } from "@/lib/supabase/server";

export type Member = {
  id: string;
  email: string;
  name: string | null;
  role: "admin" | "member";
  needs_approval: boolean; // an admin must OK their emails before they go out (ignored for admins)
  alias: string | null; // their own address, alias@<mail domain>; null = the shared outreach address
};

// Call at the top of every page and Server Function. RLS still guards the data;
// this just gives a clean redirect and the caller's member row.
// cache: the layout and the page both call it, so one render does one lookup.
export const requireMember = cache(async (): Promise<Member> => {
  const supabase = await supabaseServer();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/login");

  const { data } = await supabase
    .from("members")
    .select("id, email, name, role, needs_approval, alias")
    .eq("user_id", claims.claims.sub)
    .eq("active", true)
    .maybeSingle();
  if (!data) redirect("/login?error=not_member");
  return data as Member;
});

export async function requireAdmin(): Promise<Member> {
  const me = await requireMember();
  if (me.role !== "admin") redirect("/inbox");
  return me;
}
