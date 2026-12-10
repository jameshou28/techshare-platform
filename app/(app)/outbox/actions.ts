"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, requireMember } from "@/lib/auth";
import { notifyAuthor } from "@/lib/notify";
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
    try {
      await notifyAuthor({
        author: q.author as unknown as { id: string; email: string }, approved: false, reviewer: admin.name || admin.email,
        to: q.to_addr, subject: q.subject, note, body: q.body, threadId: q.thread_id,
      });
    } catch (e) {
      console.error(e); // it's sent back either way; the author sees it in their outbox
    }
  }
  done(q?.thread_id);
}

// The author withdraws a waiting draft or dismisses a sent-back one. Not one that's being sent right now.
export async function removeDraft(formData: FormData) {
  await requireMember();
  const db = await supabaseServer();
  await db.from("outbox").delete().eq("id", String(formData.get("id"))).in("status", ["pending", "rejected"]);
  done(String(formData.get("threadId") ?? "") || null);
}
