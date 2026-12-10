"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, requireMember } from "@/lib/auth";
import { notifyAuthor, notifyLater } from "@/lib/notify";
import { approveQueued } from "@/lib/outbound";
import { check, supabaseServer } from "@/lib/supabase/server";

// Every write goes through the signed-in client, so RLS (0005_send_approval.sql) is the real gate:
// only admins review, and authors can only remove their own drafts.

const done = (threadId?: string | null) => {
  revalidatePath("/outbox");
  if (threadId) revalidatePath(`/threads/${threadId}`);
};

export async function approve(formData: FormData) {
  const admin = await requireAdmin();
  await approveQueued(await supabaseServer(), admin, String(formData.get("id")));
  done(String(formData.get("threadId") ?? "") || null);
}

export async function sendBack(formData: FormData) {
  const admin = await requireAdmin();
  const note = String(formData.get("note") ?? "").trim() || null;
  const db = await supabaseServer();
  const { data: q } = check(
    await db
      .from("outbox")
      .update({ status: "rejected", reviewed_by: admin.id, review_note: note, error: null })
      .eq("id", String(formData.get("id")))
      .eq("status", "pending")
      .select("thread_id, to_addr, subject, body, author:members!outbox_author_id_fkey(id, email)")
      .maybeSingle(),
  );
  if (q) {
    notifyLater(() => notifyAuthor({
      author: q.author as unknown as { id: string; email: string }, approved: false, reviewer: admin.name || admin.email,
      to: q.to_addr, subject: q.subject, note, body: q.body, threadId: q.thread_id,
    }));
  }
  done(q?.thread_id);
}

// The author withdraws a waiting draft or dismisses a sent-back one, but not one being sent. An admin may
// also clear a draft stuck after its email went out but couldn't be recorded (RLS: 0009_security_review.sql).
export async function removeDraft(formData: FormData) {
  const me = await requireMember();
  const db = await supabaseServer();
  let q = db.from("outbox").delete().eq("id", String(formData.get("id")));
  if (me.role !== "admin") q = q.in("status", ["pending", "rejected"]);
  check(await q);
  done(String(formData.get("threadId") ?? "") || null);
}
