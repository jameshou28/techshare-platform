import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

// Google and magic-link sign-ins both land here with a one-time code.
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const base = process.env.APP_URL!;
  const code = url.searchParams.get("code");

  // The invite-only hook's rejection comes back as error params.
  if (!code) {
    const reason = url.searchParams.get("error_description") ?? "";
    const error = /invited/i.test(reason) ? "not_invited" : "callback";
    return NextResponse.redirect(`${base}/login?error=${error}`);
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  return NextResponse.redirect(error ? `${base}/login?error=callback` : `${base}/inbox`);
}
