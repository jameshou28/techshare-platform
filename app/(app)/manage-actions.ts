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

// Trash (0017_trash.sql): admins only, by RLS, with requireAdmin for a clean redirect. The inbox sends every ticked
// thread; a conversation's own page sends one, plus "leave" when the page shouldn't stay open.
async function forThreads(formData: FormData, run: (db: Awaited<ReturnType<typeof supabaseServer>>, ids: string[]) => PromiseLike<{ error: { message: string } | null }>) {
  await requireAdmin();
  const db = await supabaseServer();
  const ids = formData.getAll("threadId").map(String);
  // In chunks: the ids go in the query's URL.
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await run(db, ids.slice(i, i + 100));
    check({ error });
  }
  revalidatePath("/inbox");
  revalidatePath("/threads/[id]", "page");
}

export async function trashThreads(formData: FormData) {
  await forThreads(formData, (db, ids) => db.from("threads").update({ deleted_at: new Date().toISOString() }).in("id", ids).is("deleted_at", null));
  if (formData.has("leave")) redirect("/inbox");
}

export async function restoreThreads(formData: FormData) {
  await forThreads(formData, (db, ids) => db.from("threads").update({ deleted_at: null }).in("id", ids));
}

// Only what's still in Trash, so a stale page can't erase a conversation that came back. Messages, assignees, labels,
// waiting drafts and notification history go with the thread (on delete cascade); the contact and its opt-out stay.
export async function deleteThreadsForever(formData: FormData) {
  await forThreads(formData, (db, ids) => db.from("threads").delete().in("id", ids).not("deleted_at", "is", null));
  if (formData.has("leave")) redirect("/inbox?view=trash");
}
