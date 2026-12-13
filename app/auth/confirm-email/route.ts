import { NextResponse, type NextRequest } from "next/server";
import { tokenHash } from "@/lib/notify-rules";
import { supabaseAdmin } from "@/lib/supabase/server";

// The link in the confirmation email. Public (under /auth, see proxy.ts) because the token is the proof:
// only someone reading that inbox has it. Valid for 24 hours, and opening it again (or a mail scanner
// opening it first) just says it's confirmed: the token stays until a new address or removal replaces it.
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const settings = (q: string) => NextResponse.redirect(`${process.env.APP_URL}/settings?${q}`);
  if (!token) return settings("error=link");

  const hash = tokenHash(token);
  const db = supabaseAdmin();
  const { data } = await db
    .from("notify_prefs")
    .select("member_id, email, pending_email")
    .eq("token_hash", hash)
    .gt("token_expires_at", new Date().toISOString())
    .maybeSingle();
  if (!data) return settings("error=link");
  if (!data.pending_email) return settings(data.email ? "confirmed=1" : "error=link");

  const { error } = await db
    .from("notify_prefs")
    .update({ email: data.pending_email, pending_email: null })
    .eq("member_id", data.member_id)
    .eq("token_hash", hash);
  return settings(error ? "error=save" : "confirmed=1");
}
