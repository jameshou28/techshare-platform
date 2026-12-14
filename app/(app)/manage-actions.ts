"use server";

import { revalidatePath } from "next/cache";
import { STAGES, THREAD_STATUSES } from "@/lib/enums";
import { requireAdmin, requireMember } from "@/lib/auth";
import { redirect } from "next/navigation";
import { notifyAssigned, notifyLater } from "@/lib/notify";
import { check, supabaseServer } from "@/lib/supabase/server";

// Writes run as the signed-in member, so RLS still decides what's allowed.
// Inputs come from forms, so every enum is checked against an allow-list.
// A failed write throws (check), so the error page shows instead of a form that silently didn't save.

const isIn = (list: readonly string[], v: string) => list.includes(v);

export async function setThreadStatus(formData: FormData) {
  await requireMember();
  const id = String(formData.get("threadId"));
  const status = String(formData.get("status"));
  if (!isIn(THREAD_STATUSES, status)) return;
  const db = await supabaseServer();
  check(await db.from("threads").update({ status }).eq("id", id));
  revalidatePath(`/threads/${id}`);
}

// Replaces the thread's assignee set with the checked members.
export async function setAssignees(formData: FormData) {
  const me = await requireMember();
  const id = String(formData.get("threadId"));
  const want = new Set(formData.getAll("memberId").map(String));
  const db = await supabaseServer();

  const { data: current } = check(await db.from("thread_assignees").select("member_id").eq("thread_id", id));
  const have = new Set((current ?? []).map((r) => r.member_id as string));
  const add = [...want].filter((m) => !have.has(m));
  const remove = [...have].filter((m) => !want.has(m));

  // ignoreDuplicates: two people saving at once shouldn't fail on someone already added.
  if (add.length) {
    check(await db.from("thread_assignees").upsert(add.map((member_id) => ({ thread_id: id, member_id })), { ignoreDuplicates: true }));
  }
  if (remove.length) check(await db.from("thread_assignees").delete().eq("thread_id", id).in("member_id", remove));
  revalidatePath(`/threads/${id}`);
  if (add.length) notifyLater(() => notifyAssigned(id, add, { id: me.id, name: me.name || me.email }));
}

export async function updateContact(formData: FormData) {
  await requireMember();
  const id = String(formData.get("contactId"));
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

  const stage = formData.get("stage");
  if (stage !== null) {
    if (!isIn(STAGES, String(stage))) return;
    patch.stage = String(stage);
  }
  const owner = formData.get("ownerId");
  if (owner !== null) patch.owner_id = String(owner) || null;
  const org = formData.get("orgName");
  if (org !== null) patch.org_name = String(org).trim() || null;
  const notes = formData.get("notes");
  if (notes !== null) patch.notes = String(notes).trim() || null;

  const db = await supabaseServer();
  check(await db.from("contacts").update(patch).eq("id", id));
  revalidatePath(`/contacts/${id}`);
  revalidatePath("/contacts");
  revalidatePath("/threads/[id]", "page"); // thread pages show the contact's stage
}

// RLS decides: members can only add/remove unrestricted labels, admins any.
export async function toggleThreadLabel(formData: FormData) {
  await requireMember();
  const thread_id = String(formData.get("threadId"));
  const label_id = String(formData.get("labelId"));
  const db = await supabaseServer();
  // ignoreDuplicates: a double click or a stale page adding a label that's already on is fine.
  if (formData.get("on") === "true") check(await db.from("thread_labels").upsert({ thread_id, label_id }, { ignoreDuplicates: true }));
  else check(await db.from("thread_labels").delete().eq("thread_id", thread_id).eq("label_id", label_id));
  revalidatePath(`/threads/${thread_id}`);
}

// Admins only (threads_delete policy, and requireAdmin for a clean redirect). Messages, assignees, labels,
// waiting drafts and notification history go with the thread (on delete cascade); the contact and its
// opt-out stay.
export async function deleteThread(formData: FormData) {
  await requireAdmin();
  const db = await supabaseServer();
  check(await db.from("threads").delete().eq("id", String(formData.get("threadId"))));
  revalidatePath("/inbox");
  redirect("/inbox");
}
