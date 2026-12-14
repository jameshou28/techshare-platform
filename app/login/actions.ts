"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

export async function signInWithEmail(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email.includes("@")) redirect("/login?error=email");

  const supabase = await supabaseServer();
  // The invite-only hook rejects uninvited addresses. Show the same message either way
  // so the form can't be used to check who's a member.
  // The email template builds its link from this URL (see /auth/confirm).
  await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${process.env.APP_URL}/auth/confirm` } });
  // Where to land after the email link (/auth/confirm reads it). Only a path on this site.
  const next = String(formData.get("next") ?? "");
  if (next.startsWith("/") && !next.startsWith("//")) {
    (await cookies()).set("after_login", next, { httpOnly: true, sameSite: "lax", secure: true, maxAge: 3600, path: "/" });
  }
  redirect("/login?sent=1");
}

export async function signOut() {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  redirect("/login");
}
