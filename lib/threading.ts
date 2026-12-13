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

// Message-IDs this email replies to, newest first (In-Reply-To, then References right-to-left).
// Capped: the header comes from outside, and the ids end up in a database query's URL.
export function referencedIds(headers: Record<string, string> | null | undefined, max = 20): string[] {
  const ids = (v?: string) => v?.match(/<[^<>\s]+>/g) ?? [];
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
