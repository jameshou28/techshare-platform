// Pure helpers for matching an inbound email to a thread. No I/O, so node --test can run them directly.

export function header(headers: Record<string, string> | null | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
}

// "Re: Fwd: RE: Hello" -> "hello"
export function normalizeSubject(subject: string | null | undefined): string {
  let s = (subject ?? "").trim();
  for (let prev = ""; prev !== s; ) {
    prev = s;
    s = s.replace(/^(re|fwd?|aw|sv)(\[\d+\])?\s*:\s*/i, "");
  }
  return s.toLowerCase();
}

// A Message-ID as we store and reuse it. Quotes, commas, backslashes and parentheses are refused: they
// break the database's list filter and have no business in a header we send back out.
const MESSAGE_ID = /<[^<>\s"\\,()]+>/g;
export const isMessageId = (id: string | null | undefined): id is string => !!id && /^<[^<>\s"\\,()]+>$/.test(id);

// The bare address from a From/To value. The real address is the last <...>: a display name like
// "<partner@org.org>" <attacker@evil.com> must not pass for partner@org.org.
export function bareAddress(addr: string): string {
  return (addr.match(/<([^<>]+)>\s*$/)?.[1] ?? addr).trim().toLowerCase();
}

// Message-IDs this email replies to, newest first (In-Reply-To, then References right-to-left).
// Capped: the header comes from outside, and the ids end up in a database query's URL.
export function referencedIds(headers: Record<string, string> | null | undefined, max = 20): string[] {
  const ids = (v?: string) => v?.match(MESSAGE_ID) ?? [];
  const inReplyTo = ids(header(headers, "in-reply-to"));
  const refs = ids(header(headers, "references")).reverse();
  return [...new Set([...inReplyTo, ...refs])].slice(0, max);
}

export type OpenThread = { id: string; subject: string };

// 1. a referenced Message-ID we stored -> that thread
// 2. else an open thread with this contact and the same normalized subject
// 3. else null -> caller starts a new thread
export function chooseThread(
  incoming: { refs: string[]; subject: string },
  known: { threadByMessageId: Map<string, string>; openThreadsForContact: OpenThread[] },
): string | null {
  for (const ref of incoming.refs) {
    const hit = known.threadByMessageId.get(ref);
    if (hit) return hit;
  }
  const subj = normalizeSubject(incoming.subject);
  if (!subj) return null; // blank subjects would merge unrelated mail
  return known.openThreadsForContact.find((t) => normalizeSubject(t.subject) === subj)?.id ?? null;
}

// Plain text from an HTML-only email, keeping line breaks, so its first line can be read.
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

// Removes <meta> tags from email HTML before display (see components/EmailBody.tsx). Repeated until
// nothing changes, so "<me<meta>ta …>" can't reassemble into a working tag.
export function stripMeta(html: string): string {
  for (let prev = ""; prev !== html; ) {
    prev = html;
    html = html.replace(/<meta\b[^>]*>/gi, "");
  }
  return html;
}

// Reply "STOP" / "unsubscribe" on its own first line opts the contact out.
export function isOptOut(text: string | null | undefined): boolean {
  const first = (text ?? "").trim().split(/\r?\n/, 1)[0].trim();
  return /^(stop|unsubscribe)[.!]?$/i.test(first);
}

// Out-of-office and other machine replies (RFC 3834).
export function isAutoReply(headers: Record<string, string> | null | undefined): boolean {
  const v = header(headers, "auto-submitted");
  return !!v && v.toLowerCase() !== "no";
}
