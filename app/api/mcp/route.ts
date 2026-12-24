import type { AuthInfo } from "@modelcontextprotocol/server";
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { z } from "zod";
import { agentSession, type AgentSession } from "@/lib/agent-auth";
import { isEmail, MAX_RECIPIENTS, parseRecipients } from "@/lib/compose";
import { STAGES, THREAD_STATUSES } from "@/lib/enums";
import { notifyAssigned, notifyLater } from "@/lib/notify";
import { aliasAddress, outreachAddress, sendOutbound, type SendResult } from "@/lib/outbound";
import { htmlToText } from "@/lib/threading";

// MCP server for volunteers' AI agents (Claude Code, Claude Desktop, Cursor, ...). An agent connects with a
// personal access token from Settings and acts as that member: same visibility (RLS, restricted labels), and
// emails follow the member's approval setting and the safety scan, exactly like the app's own forms.
// Not under proxy.ts (it skips /api); the bearer token is the auth.

type Ctx = { http?: { authInfo?: AuthInfo } };
const session = (ctx: Ctx) => ctx.http?.authInfo?.extra?.session as AgentSession;
const json = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 1) }] });
const fail = (message: string) => ({ isError: true, content: [{ type: "text" as const, text: message }] });
const like = (s: string) => `%${s.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
// The same, as a value inside .or(): quoted, or a comma or parenthesis in it would end the filter early.
const orLike = (s: string) => `"${like(s).replace(/["\\]/g, (c) => `\\${c}`)}"`;
const id = z.uuid();

// Extra recipients for send_reply / send_email, besides the contact. Same checks as the app's To / Cc / Bcc boxes.
const addresses = (what: string) => z.array(z.string().max(320)).max(MAX_RECIPIENTS - 1).default([]).describe(what);
const copies = {
  also_to: addresses("More To addresses besides the contact."),
  cc: addresses("Cc addresses."),
  bcc: addresses("Bcc addresses: they get a copy, hidden from everyone else."),
};
const extraRecipients = (c: { also_to: string[]; cc: string[]; bcc: string[] }) =>
  parseRecipients({ to: c.also_to.join(","), cc: c.cc.join(","), bcc: c.bcc.join(",") });

const WHY_QUEUED = {
  approval: "Your emails need an admin's approval, so it waits for one.",
  agent_first: "This is the first email from this agent, so a person approves it first. Once one is approved, emails the safety scan passes go out on their own.",
  flagged: "The safety scan flagged it, so a person reviews it before it goes out.",
} as const;

// What a send returned, in words an agent can act on.
function sendOutcome(res: SendResult) {
  if (res.ok) {
    return json(res.queued ? { status: "waiting_for_approval", why: WHY_QUEUED[res.reason] } : { status: "sent", thread_id: res.threadId });
  }
  if (res.needs === "existing") {
    return json({
      status: "already_contacted",
      error: res.error,
      existing_thread: res.existing,
      next: res.existing?.threadId
        ? "Use send_reply on existing_thread.threadId instead. Only start a new conversation if your user explicitly asks; then call again with allow_existing_contact: true."
        : "Tell your user. Only start a new conversation if they explicitly ask; then call again with allow_existing_contact: true.",
    });
  }
  return fail(res.error);
}

const handler = createMcpHandler(
  (server) => {
    server.registerTool(
      "whoami",
      { title: "Who am I", description: "The member this token acts as, their role, and how this agent's emails get sent (approval needed or automatic)." },
      async (ctx) => {
        const { me, trusted } = session(ctx);
        return json({
          id: me.id, name: me.name, email: me.email, role: me.role,
          sends_from: me.alias ? aliasAddress(me.alias) : outreachAddress(), // new conversations; replies keep their thread's address
          emails_need_approval: me.role !== "admin" && me.needs_approval,
          agent_trusted: trusted,
          sending: !trusted ? WHY_QUEUED.agent_first : "Emails the safety scan passes go out on their own; flagged ones wait for a person.",
        });
      },
    );

    server.registerTool(
      "list_threads",
      {
        title: "List threads",
        description: "Email conversations in the shared inbox, newest first. view: mine (assigned to you), unassigned, or all.",
        inputSchema: z.object({
          view: z.enum(["mine", "unassigned", "all"]).default("all"),
          status: z.enum([...THREAD_STATUSES, "any"]).default("open"),
          search: z.string().max(200).optional().describe("Matches the subject."),
          limit: z.number().int().min(1).max(100).default(25),
        }),
      },
      async ({ view, status, search, limit }, ctx) => {
        const { db, me } = session(ctx);
        let q = db
          .from("threads")
          .select("id, subject, status, last_message_at, contacts(id, email, org_name, stage), thread_assignees(member_id), thread_labels(labels(name)), messages(count)")
          .is("deleted_at", null)
          .order("last_message_at", { ascending: false })
          .limit(200);
        if (status !== "any") q = q.eq("status", status);
        if (search) q = q.ilike("subject", like(search));
        const { data, error } = await q;
        if (error) return fail(error.message);
        type Row = { id: string; subject: string; status: string; last_message_at: string; contacts: unknown; thread_assignees: { member_id: string }[]; thread_labels: { labels: { name: string } | null }[]; messages: { count: number }[] };
        const rows = ((data ?? []) as unknown as Row[])
          .filter((t) => (view === "mine" ? t.thread_assignees.some((a) => a.member_id === me.id) : view === "unassigned" ? t.thread_assignees.length === 0 : true))
          .slice(0, limit)
          .map((t) => ({
            thread_id: t.id,
            subject: t.subject,
            status: t.status,
            last_message_at: t.last_message_at,
            contact: t.contacts,
            assignee_ids: t.thread_assignees.map((a) => a.member_id),
            labels: t.thread_labels.map((l) => l.labels?.name).filter(Boolean),
            messages: t.messages[0]?.count ?? 0,
          }));
        return json(rows);
      },
    );

    server.registerTool(
      "read_thread",
      {
        title: "Read a thread",
        description: "Every message in a thread, oldest first, with its contact, assignees, labels and any drafts waiting for approval.",
        inputSchema: z.object({ thread_id: id }),
      },
      async ({ thread_id }, ctx) => {
        const { db } = session(ctx);
        const [{ data: t }, { data: msgs }, { data: drafts }] = await Promise.all([
          db.from("threads").select("id, subject, status, contacts(id, email, org_name, stage, opted_out, notes), thread_assignees(members(id, name, email)), thread_labels(labels(name))").eq("id", thread_id).maybeSingle(),
          db.from("messages").select("direction, from_addr, to_addrs, cc_addrs, bcc_addrs, created_at, text, html, sender:members!messages_sent_by_fkey(name, email)").eq("thread_id", thread_id).order("created_at"),
          db.from("outbox").select("status, body, review_note, created_at").eq("thread_id", thread_id),
        ]);
        if (!t) return fail("No thread with that id that you can see.");
        return json({
          ...t,
          messages: (msgs ?? []).map(({ text, html, ...m }) => ({ ...m, body: (text || (html ? htmlToText(html) : "")).slice(0, 8000) })),
          drafts_waiting: drafts ?? [],
        });
      },
    );

    server.registerTool(
      "list_contacts",
      {
        title: "List contacts",
        description: "Outreach contacts (schools, libraries, partners), most recently updated first.",
        inputSchema: z.object({
          stage: z.enum(STAGES).optional(),
          search: z.string().max(200).optional().describe("Matches the email or organization."),
          limit: z.number().int().min(1).max(200).default(50),
        }),
      },
      async ({ stage, search, limit }, ctx) => {
        const { db } = session(ctx);
        let q = db.from("contacts").select("id, email, org_name, stage, opted_out, notes, owner_id, updated_at").order("updated_at", { ascending: false }).limit(limit);
        if (stage) q = q.eq("stage", stage);
        if (search) q = q.or(`email.ilike.${orLike(search)},org_name.ilike.${orLike(search)}`);
        const { data, error } = await q;
        return error ? fail(error.message) : json(data);
      },
    );

    server.registerTool(
      "list_members",
      { title: "List team members", description: "Active TechShare members, for assigning threads or setting a contact's owner." },
      async (ctx) => {
        const { data, error } = await session(ctx).db.from("members").select("id, name, email, role").eq("active", true).order("name");
        return error ? fail(error.message) : json(data);
      },
    );

    server.registerTool(
      "list_labels",
      { title: "List labels", description: "Labels you can put on threads. Restricted labels hide a thread from members not on the label's list; only admins can add or remove them." },
      async (ctx) => {
        const { data, error } = await session(ctx).db.from("labels").select("id, name, restricted").order("name");
        return error ? fail(error.message) : json(data);
      },
    );

    server.registerTool(
      "send_reply",
      {
        title: "Reply on a thread",
        description:
          "Replies to the thread's contact from the thread's address, signed with your name. Nobody else is copied unless you list them: to reply all, pass the people read_thread shows on the last message (from, to_addrs, cc_addrs) in cc, leaving out the contact and TechShare addresses. Every email goes through a safety scan. It waits for a person to approve it if the scan flags it, if it's this agent's first email, or if your emails need approval; otherwise it's sent.",
        inputSchema: z.object({ thread_id: id, body: z.string().min(1).max(20000), ...copies }),
      },
      async ({ thread_id, body, ...c }, ctx) => {
        const { db, me, tokenId, trusted } = session(ctx);
        const extra = extraRecipients(c);
        if ("bad" in extra) return fail(`"${extra.bad}" isn't a plain email address.`);
        return sendOutcome(await sendOutbound(db, me, { kind: "reply", threadId: thread_id, body, extra }, { agent: { tokenId, trusted } }));
      },
    );

    server.registerTool(
      "send_email",
      {
        title: "Start a conversation",
        description:
          "Starts a new conversation with `to` as its contact, from your own TechShare address (or the shared one if you have none), signed with your name. Refuses if the team has already emailed this address (use send_reply on that thread instead) unless allow_existing_contact is true. Same safety-scan and approval rules as send_reply.",
        inputSchema: z.object({
          to: z.string().max(320),
          org_name: z.string().max(200).optional(),
          subject: z.string().min(1).max(300),
          body: z.string().min(1).max(20000),
          allow_existing_contact: z.boolean().default(false).describe("Only when your user explicitly wants a second, separate conversation."),
          ...copies,
        }),
      },
      async ({ to, org_name, subject, body, allow_existing_contact, ...c }, ctx) => {
        const { db, me, tokenId, trusted } = session(ctx);
        if (!isEmail(to.trim())) return fail("Use one plain email address, like name@org.org. Put anyone else in also_to, cc or bcc.");
        const extra = extraRecipients(c);
        if ("bad" in extra) return fail(`"${extra.bad}" isn't a plain email address.`);
        return sendOutcome(
          await sendOutbound(
            db, me, { kind: "new", to: to.trim(), orgName: org_name?.trim() || null, subject, body, extra },
            { allowExisting: allow_existing_contact, agent: { tokenId, trusted } },
          ),
        );
      },
    );

    server.registerTool(
      "set_thread_status",
      { title: "Set thread status", description: "open, waiting (for their reply) or done.", inputSchema: z.object({ thread_id: id, status: z.enum(THREAD_STATUSES) }) },
      async ({ thread_id, status }, ctx) => {
        const { error, count } = await session(ctx).db.from("threads").update({ status }, { count: "exact" }).eq("id", thread_id);
        return error ? fail(error.message) : count ? json({ ok: true }) : fail("No thread with that id that you can see.");
      },
    );

    server.registerTool(
      "assign_thread",
      {
        title: "Assign a thread",
        description: "Adds and/or removes assignees (member ids from list_members). People you add get an email about it.",
        inputSchema: z.object({ thread_id: id, add: z.array(id).default([]), remove: z.array(id).default([]) }),
      },
      async ({ thread_id, add, remove }, ctx) => {
        const { db, me } = session(ctx);
        const { data: viewers } = await db.rpc("thread_viewers", { t: thread_id });
        const canSee = new Set((viewers ?? []) as string[]);
        const blocked = add.filter((m) => !canSee.has(m));
        if (blocked.length) return fail(`These members can't see this thread (restricted label), so they can't be assigned: ${blocked.join(", ")}`);
        if (add.length) {
          const { error } = await db.from("thread_assignees").upsert(add.map((member_id) => ({ thread_id, member_id })), { ignoreDuplicates: true });
          if (error) return fail(error.message);
          notifyLater(() => notifyAssigned(thread_id, add, { id: me.id, name: me.name || me.email }));
        }
        if (remove.length) {
          const { error } = await db.from("thread_assignees").delete().eq("thread_id", thread_id).in("member_id", remove);
          if (error) return fail(error.message);
        }
        return json({ ok: true });
      },
    );

    server.registerTool(
      "label_thread",
      {
        title: "Add or remove a label",
        description: "Puts a label (by name, from list_labels) on a thread or takes it off.",
        inputSchema: z.object({ thread_id: id, label: z.string().min(1).max(100), on: z.boolean() }),
      },
      async ({ thread_id, label, on }, ctx) => {
        const { db } = session(ctx);
        const { data: l } = await db.from("labels").select("id").ilike("name", label.replace(/[%_\\]/g, (c) => `\\${c}`)).maybeSingle();
        if (!l) return fail(`No label called "${label}". See list_labels.`);
        const { error } = on
          ? await db.from("thread_labels").upsert({ thread_id, label_id: l.id }, { ignoreDuplicates: true })
          : await db.from("thread_labels").delete().eq("thread_id", thread_id).eq("label_id", l.id);
        return error ? fail(error.code === "42501" ? "Only admins can add or remove restricted labels." : error.message) : json({ ok: true });
      },
    );

    server.registerTool(
      "update_contact",
      {
        title: "Update a contact",
        description: "Changes a contact's pipeline stage, organization, notes or owner (a member id; null to clear). Omitted fields stay as they are.",
        inputSchema: z.object({
          contact_id: id,
          stage: z.enum(STAGES).optional(),
          org_name: z.string().max(200).nullable().optional(),
          notes: z.string().max(5000).nullable().optional(),
          owner_id: id.nullable().optional(),
        }),
      },
      async ({ contact_id, ...fields }, ctx) => {
        const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
        if (!Object.keys(patch).length) return fail("Nothing to change.");
        const { error, count } = await session(ctx).db.from("contacts").update({ ...patch, updated_at: new Date().toISOString() }, { count: "exact" }).eq("id", contact_id);
        return error ? fail(error.message) : count ? json({ ok: true }) : fail("No contact with that id.");
      },
    );
  },
  { serverInfo: { name: "techshare-outreach", version: "1.0.0" } },
);

async function verifyToken(_req: Request, bearer?: string): Promise<AuthInfo | undefined> {
  if (!bearer) return undefined;
  const s = await agentSession(bearer);
  return s ? { token: bearer, clientId: s.me.id, scopes: [], extra: { session: s } } : undefined;
}

// A 401 points clients at /.well-known/oauth-protected-resource, which is how claude.ai finds the Allow page.
const authed = withMcpAuth(handler, verifyToken, { required: true, resourceMetadataPath: "/.well-known/oauth-protected-resource" });
export { authed as GET, authed as POST };
