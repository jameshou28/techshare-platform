// Pure helpers for building outbound mail. No I/O, so node --test runs them directly.
import { isMessageId } from "./threading.ts";

export function replySubject(subject: string): string {
  const s = subject.trim();
  return /^re\s*:/i.test(s) ? s : `Re: ${s}`;
}

// Every outbound email carries the org's mailing address and an opt-out line (CAN-SPAM).
// ORG_MAILING_ADDRESS includes the org name, e.g. "TechShare Project, 123 Main St, City, ST 00000".
export function footer(mailingAddress: string): string {
  return `--\n${mailingAddress}\nReply STOP to stop receiving emails from us.`;
}

// Browsers submit textarea line breaks as \r\n.
export const normalizeNewlines = (s: string) => s.replace(/\r\n?/g, "\n");

export function withFooter(body: string, mailingAddress: string): string {
  return `${body.trimEnd()}\n\n${footer(mailingAddress)}`;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Plain text from the compose box -> simple safe HTML (paragraphs + line breaks).
export function textToHtml(text: string): string {
  return normalizeNewlines(text)
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

// References = earlier Message-IDs in order, capped so the header stays a sane length.
export function threadingHeaders(messageIdsOldestFirst: string[], ownId: string): Record<string, string> {
  const ids = messageIdsOldestFirst.filter(isMessageId).slice(-20); // a malformed stored id would break the header
  const headers: Record<string, string> = { "Message-ID": ownId };
  if (ids.length) {
    headers["In-Reply-To"] = ids[ids.length - 1];
    headers["References"] = ids.join(" ");
  }
  return headers;
}

// One plain address. No commas, semicolons or quotes (they'd split into several recipients), and no
// trailing dot (a different spelling of the same address would slip past an opt-out lookup).
export function isEmail(s: string): boolean {
  return /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]+$/.test(s);
}
