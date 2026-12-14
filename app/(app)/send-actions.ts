"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { isEmail } from "@/lib/compose";
import { sendOutbound } from "@/lib/outbound";
import { supabaseServer } from "@/lib/supabase/server";
import type { FormState } from "@/components/SendForm";

export async function replyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await requireMember();
  const threadId = String(formData.get("threadId") ?? "");
  const res = await sendOutbound(
    await supabaseServer(),
    me,
    { kind: "reply", threadId, body: String(formData.get("body") ?? "") },
    { confirmToken: formData.get("confirm") === "on" ? String(formData.get("confirmToken") ?? "") : undefined },
  );
  if (!res.ok) return { error: res.error, scan: res.scan, needs: res.needs, confirmToken: res.confirmToken, existing: res.existing };
  revalidatePath(`/threads/${threadId}`);
  return res.queued ? { queued: true } : { sent: true };
}

export async function composeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await requireMember();
  const to = String(formData.get("to") ?? "").trim();
  if (!isEmail(to)) return { error: "Enter one plain email address, like name@org.org." };
  const res = await sendOutbound(
    await supabaseServer(),
    me,
    {
      kind: "new",
      to,
      orgName: String(formData.get("orgName") ?? "").trim() || null,
      subject: String(formData.get("subject") ?? ""),
      body: String(formData.get("body") ?? ""),
    },
    {
      confirmToken: formData.get("confirm") === "on" ? String(formData.get("confirmToken") ?? "") : undefined,
      allowExisting: formData.get("allowExisting") === "on",
    },
  );
  if (!res.ok) return { error: res.error, scan: res.scan, needs: res.needs, confirmToken: res.confirmToken, existing: res.existing };
  redirect(res.queued ? "/outbox" : `/threads/${res.threadId}`);
}
