"use server";

import { headers } from "next/headers";
import { isEmail } from "@/lib/compose";
import { DUPLICATE } from "@/lib/enums";
import { notifyAccessRequest, notifyLater } from "@/lib/notify";
import { tokenHash } from "@/lib/notify-rules";
import { supabaseAdmin } from "@/lib/supabase/server";

export type RequestState = { done?: boolean; error?: string };

// ponytail: a fixed per-network limit; a captcha if real spam ever gets past it and the honeypot.
const PER_IP_PER_HOUR = 5;

// Public (no sign-in). Every outcome except a typo or the rate limit answers the same "thanks", so the form
// can't be used to learn who's a member, who already asked, or who's blocked.
export async function requestAccess(_prev: RequestState, formData: FormData): Promise<RequestState> {
  if (formData.get("website")) return { done: true }; // honeypot: only bots fill it
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  const note = String(formData.get("note") ?? "").trim().slice(0, 500) || null;
  if (!name) return { error: "Add your name." };
  if (!isEmail(email)) return { error: "Enter one email address, like you@gmail.com." };

  const db = supabaseAdmin();
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const ipHash = ip ? tokenHash(ip) : null;
  if (ipHash) {
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await db.from("access_requests").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", since);
    if ((count ?? 0) >= PER_IP_PER_HOUR) return { error: "Too many requests from your network. Try again in an hour." };
  }

  const [{ data: blocked }, { data: member }] = await Promise.all([
    db.from("access_requests").select("id").eq("email", email).eq("status", "blocked").limit(1).maybeSingle(),
    db.from("members").select("id").eq("email", email).eq("active", true).maybeSingle(),
  ]);
  if (blocked || member) return { done: true };

  const { error } = await db.from("access_requests").insert({ email, name, note, ip_hash: ipHash });
  if (error?.code === DUPLICATE) return { done: true }; // already waiting
  if (error) return { error: "Something went wrong. Try again." };
  notifyLater(() => notifyAccessRequest({ name, email, note }));
  return { done: true };
}
