import { NextResponse, type NextRequest } from "next/server";
import { ingest } from "@/lib/inbound";
import { notifyNewMessage } from "@/lib/notify";
import { resend } from "@/lib/resend";
import { supabaseAdmin } from "@/lib/supabase/server";

export async function POST(req: NextRequest) {
  const payload = await req.text();
  let event;
  try {
    event = resend.webhooks.verify({
      payload,
      headers: {
        id: req.headers.get("svix-id") ?? "",
        timestamp: req.headers.get("svix-timestamp") ?? "",
        signature: req.headers.get("svix-signature") ?? "",
      },
      webhookSecret: process.env.RESEND_WEBHOOK_SECRET!,
    });
  } catch {
    return new NextResponse("invalid signature", { status: 400 });
  }

  if (event.type !== "email.received") return NextResponse.json({ ignored: event.type });

  // The webhook only carries metadata; the body and headers come from the API.
  const { data: email, error } = await resend.emails.receiving.get(event.data.email_id);
  if (error || !email) return new NextResponse("could not fetch email", { status: 502 }); // Resend retries

  const db = supabaseAdmin();
  const result = await ingest(db, email, process.env.OUTREACH_FROM!);

  // Duplicates were already notified; out-of-office replies aren't worth a ping.
  let notified: string[] = [];
  if ("threadId" in result && !result.autoReply) {
    try {
      notified = await notifyNewMessage(db, { threadId: result.threadId, from: email.from, subject: email.subject, text: email.text, html: email.html });
    } catch (e) {
      // The message is saved; a failed ping must not make Resend retry (that's handled as a duplicate anyway).
      console.error(e);
    }
  }
  return NextResponse.json({ ...result, notified: notified.length });
}
