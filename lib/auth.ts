import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

export type Member = {
  id: string;
  email: string;
  name: string | null;
  role: "admin" | "member";
};

// Call at the top of every page and Server Function. RLS still guards the data;
// this just gives a clean redirect and the caller's member row.
export async function requireMember(): Promise<Member> {
  const supabase = await supabaseServer();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/login");

  const { data } = await supabase
    .from("members")
    .select("id, email, name, role")
    .eq("user_id", claims.claims.sub)
    .eq("active", true)
    .maybeSingle();
  if (!data) redirect("/login?error=not_member");
  return data as Member;
}

export async function requireAdmin(): Promise<Member> {
  const me = await requireMember();
  if (me.role !== "admin") redirect("/inbox");
  return me;
}
