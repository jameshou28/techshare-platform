import { NextResponse, type NextRequest } from "next/server";
import { Resend } from "resend";
import { ingest } from "@/lib/inbound";
import { supabaseAdmin } from "@/lib/supabase/server";

const resend = new Resend(process.env.RESEND_API_KEY);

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

  const result = await ingest(supabaseAdmin(), email, process.env.OUTREACH_FROM!);
  return NextResponse.json(result);
}
