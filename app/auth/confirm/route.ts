import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

// Email sign-in links land here (the link is built by the email templates, see docs/SETUP.md). The token hash
// is verified on the server, so the link works in any browser, unlike Supabase's default PKCE link, which only
// works in the browser that asked for it.
export async function GET(request: NextRequest) {
  const base = process.env.APP_URL!;
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  if (!tokenHash) return NextResponse.redirect(`${base}/login?error=callback`);

  const supabase = await supabaseServer();
  // "email" covers both the magic-link and the first-sign-in (confirm sign-up) emails.
  const { error } = await supabase.auth.verifyOtp({ type: "email", token_hash: tokenHash });
  if (error) return NextResponse.redirect(`${base}/login?error=callback`);
  // Back to where sign-in started (set by the login form; same browser only), else the inbox.
  const next = request.cookies.get("after_login")?.value;
  const res = NextResponse.redirect(`${base}${next?.startsWith("/") && !next.startsWith("//") ? next : "/inbox"}`);
  res.cookies.delete("after_login");
  return res;
}
