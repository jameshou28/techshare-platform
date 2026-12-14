// Pure helpers for building outbound mail. No I/O, so node --test runs them directly.
import { isMessageId } from "./threading.ts";

export function replySubject(subject: string): string {
  const s = subject.trim();
  return /^re\s*:/i.test(s) ? s : `Re: ${s}`;
}

// Browsers submit textarea line breaks as \r\n.
export const normalizeNewlines = (s: string) => s.replace(/\r\n?/g, "\n");

// Every outbound email ends with an opt-out line, and the org's mailing address when one is set
// (ORG_MAILING_ADDRESS, e.g. "The TechShare Project, PO Box 1, City, ST 00000"; optional by choice, 2026-12-13).
export function withFooter(body: string, mailingAddress?: string): string {
  const address = mailingAddress?.trim() ? `${mailingAddress.trim()}\n` : "";
  return `${body.trimEnd()}\n\n--\n${address}Reply STOP to stop receiving emails from us.`;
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
