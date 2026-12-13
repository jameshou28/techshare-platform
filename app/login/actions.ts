"use server";

import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

export async function signInWithGoogle() {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${process.env.APP_URL}/auth/callback` },
  });
  if (error || !data.url) redirect("/login?error=oauth");
  redirect(data.url);
}

export async function signInWithEmail(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email.includes("@")) redirect("/login?error=email");

  const supabase = await supabaseServer();
  // The invite-only hook rejects uninvited addresses. Show the same message either way
  // so the form can't be used to check who's a member.
  // The email template builds its link from this URL (see /auth/confirm).
  await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${process.env.APP_URL}/auth/confirm` } });
  redirect("/login?sent=1");
}

export async function signOut() {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  redirect("/login");
}
