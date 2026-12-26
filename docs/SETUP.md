# TechShare Outreach Inbox: setup

Everything needed to take this repo from GitHub to a working shared inbox.
Do **Part 1 (dev)** on your personal domain first. **Part 2 (prod)** repeats it for `techshareproject.org`. The code is the same in both; only the settings differ.

Throughout this guide:

| Placeholder | Dev example | Prod |
|---|---|---|
| `<domain>` | `yourname.com` | `techshareproject.org` |
| `MAIL_DOMAIN` | `mail.yourname.com` | `mail.techshareproject.org` |
| `OUTREACH_FROM` | `outreach@mail.yourname.com` | `outreach@mail.techshareproject.org` |
| `APP_URL` | `https://techshare-inbox-dev.vercel.app` | `https://techshare-inbox.vercel.app` (or a custom domain) |

Mail runs on a **`mail.` subdomain**, so none of this touches the root domain's existing email (for example, the Gmail account).

**What you'll need:** a Resend account, a Supabase account, a Vercel account, access to the domain's DNS, and Node 24 and Docker for local development.

---

## Checklist

**Part 1: dev (personal domain)**
- [ ] 1. Supabase project created, migrations run
- [ ] 2. Supabase auth configured: URLs, invite-only hook, email via Resend SMTP
- [ ] 3. (none: Google sign-in was removed)
- [ ] 4. First admin added
- [ ] 5. Resend domain verified for sending + receiving
- [ ] 6. Gemini keys created
- [ ] 7. Vercel project deployed with all env vars
- [ ] 8. Resend webhook pointing at the deployment
- [ ] 9. GitHub `main` protected
- [ ] 10. Verification checklist passed

**Part 2: prod (techshareproject.org)**
- [ ] Repeat 1–8 with prod values, then run 10 again

---

## Part 1: dev

### 1. Supabase project and database

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**. Name: `techshare-inbox-dev`. Save the database password somewhere safe.
2. Run the migrations, **in order**. Either:
   - **CLI (recommended):**
     ```bash
     npx supabase login
     npx supabase link --project-ref <project-ref>   # the ref is in the project URL
     npx supabase db push                             # applies every file in supabase/migrations/
     ```
   - **or by hand:** open **SQL Editor** and paste and run each file in `supabase/migrations/`, one at a time, in order (`0001_init.sql`, `0002_send_scan.sql`, and so on through the highest number).
3. **Project Settings → API Keys.** Copy these for step 7:
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - Publishable key (`sb_publishable_…`) → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - Secret key (`sb_secret_…`) → `SUPABASE_SECRET_KEY`. **Server only. Never put it in a `NEXT_PUBLIC_` variable.**

### 2. Supabase auth settings

**a. URLs:** **Authentication → URL Configuration**
- Site URL: `APP_URL`
- Redirect URLs: add `APP_URL/auth/confirm` (email links). Add `http://localhost:3000/auth/confirm` too if you'll run the app locally against this project.

**b. Invite-only hook:** **Authentication → Hooks → Add hook → Before User Created**
- Type: **Postgres function**. Schema: `public`. Function: `hook_invite_only`.
- Enable it. This rejects any sign-up whose email isn't in `members`, so only invited addresses can get a sign-in link.
- Leave **"Allow new users to sign up"** turned **on** under **Authentication → Sign In / Providers**. The hook decides who gets in; with sign-ups off, even invited people couldn't create their account.
- Leave **"Confirm email"** turned **on** (same page, under Email). Otherwise someone could sign up an invited address with a password before its owner first signs in, and keep using that password.

**c. Email links through Resend (required):** Supabase's built-in email only sends to members of your Supabase team, and only a few emails per hour. Volunteers need their sign-in links sent through Resend, so do this after step 5 has verified the domain:
- **Authentication → Emails → SMTP Settings → Enable custom SMTP**
  - Sender email: `no-reply@MAIL_DOMAIN` · Sender name: `TechShare Outreach`
  - Host: `smtp.resend.com` · Port: `465` · Username: `resend` · Password: a Resend API key (you can create a separate "Sending access" key just for this)
- **Authentication → Emails → Templates:** in both **Magic link** and **Confirm signup**, replace the template with the contents of `supabase/templates/magic_link.html` (same text in both). Its link is verified by the app's server, so it works on a different device than the one that asked for it. The default link only works in the browser that asked, so a link opened on a phone fails with "Sign-in link expired or was already used".
- **Authentication → Rate Limits:** raise "emails sent per hour" if needed (30 is plenty).

### 3. (Removed) Google sign-in

Sign-in is by email link only (decided 2026-12-13). Leave Supabase's Google provider off.

### 4. First admin

Supabase **SQL Editor**:

```sql
insert into members (email, name, role) values ('you@example.com', 'Your Name', 'admin');
```

The email must be lowercase. Sign in with that address (email link), and invite everyone else from **Members** in the app.

### 5. Resend: sending and receiving

1. Go to [resend.com](https://resend.com) → **Domains → Add domain** → `MAIL_DOMAIN` (the `mail.` subdomain, not the root).
2. **Sending:** add the DNS records Resend shows (DKIM `TXT`, plus SPF `TXT` and `MX` on `send.MAIL_DOMAIN`) at your DNS provider. Wait for **Verified**.
3. **Receiving:** on the same domain, turn on **Receiving** and add the `MX` record Resend shows for `MAIL_DOMAIN`. Mail to anything `@MAIL_DOMAIN` now goes to Resend.
   - Only mail to `OUTREACH_FROM`, a member's address or a group's address becomes threads. Everything else, including replies to `notify@`, is acknowledged and dropped.
   - **Optional, admin addresses on the root domain** (`james@yourname.com` when `MAIL_DOMAIN` is `mail.yourname.com`), for signing up to services that want a domain email: add the root domain in Resend too, publish its DNS records, and turn on **Receiving**. Skip this if the root domain already has `MX` records, because it would take over that mail. In that case also pick a `MAIL_DOMAIN` that doesn't start with `mail.` (such as `outreach.yourname.com`): with `mail.`, the app treats root-domain addresses as its own and drops mail from them. Only active admins get one, with the same name as their `mail.` address, and only admins see its conversations.
4. **Optional:** add a DMARC record for `MAIL_DOMAIN` (`_dmarc.MAIL_DOMAIN TXT "v=DMARC1; p=none;"`) to help deliverability.
5. **API Keys → Create API key → permission "Full access"** → `RESEND_API_KEY`.
   - It has to be full access. The app reads received emails and attachments, which a "Sending access" key can't do.

### 6. Gemini keys (outgoing-mail safety scan)

1. Go to [aistudio.google.com/apikey](https://aistudio.google.com/apikey) → **Create API key**. Repeat in other Google Cloud projects if you want more free quota.
2. Put them comma-separated in `GEMINI_API_KEYS=key1,key2,key3`. The app moves to the next key when one runs out of quota.
3. Things to know:
   - On the free tier, Google may use what you send it to improve its products. The app blocks credentials, SSNs and card numbers **before** anything reaches Gemini, but the rest of each outgoing email is sent to Google.
   - Check Google's terms on spreading usage across several projects' keys.
   - If every key fails, emails still send, but only after the sender confirms a "scan unavailable" warning.
4. Optional: `GEMINI_MODEL` (default `gemini-3.1-flash-lite`).
5. Optional, preferred: Vercel AI Gateway. In Vercel → **AI Gateway → API keys**, create a key and set it as `AI_GATEWAY_API_KEY` (Production). The scan then runs on `amazon/ergo-1.0` (covered by Vercel's Token Pass, served from Amazon Bedrock, prompts not used for training). Set `AI_GATEWAY_MODEL` to use another gateway model. The free keys above become the fallback when the gateway fails or runs out of credit.

### 7. Vercel deployment

1. Go to [vercel.com/new](https://vercel.com/new) → import `jameshou28/techshare-platform` → project name `techshare-inbox-dev`. The framework (Next.js) is detected automatically.
2. **Settings → Environment Variables** (Production environment):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | from step 1 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | from step 1 |
| `SUPABASE_SECRET_KEY` | from step 1 |
| `RESEND_API_KEY` | from step 5 |
| `RESEND_WEBHOOK_SECRET` | from step 8 (add it after creating the webhook, then redeploy) |
| `MAIL_DOMAIN` | e.g. `mail.yourname.com` |
| `OUTREACH_FROM` | e.g. `outreach@mail.yourname.com` |
| `ORG_MAILING_ADDRESS` | optional. Postal address incl. org name for the email footer (CAN-SPAM expects one for commercial mail; a PO box works). Left out, emails end with the signature. There is no "reply STOP" line, but replies saying STOP or unsubscribe still opt the contact out. |
| `APP_URL` | the project's production URL, no trailing slash |
| `GEMINI_API_KEYS` | from step 6 |

   **Never set** `RESEND_BASE_URL` or `GEMINI_BASE_URL` on Vercel. They point the app at local fake servers.
3. Deploy. Your `APP_URL` is the **production** URL (`<project>.vercel.app`), which stays the same between deploys.
   - **Don't** point Resend at a *preview* URL. Previews change with every deploy and are behind Vercel's login, so Resend's webhook would be blocked.
4. If `APP_URL` changed, update Supabase (step 2a) to match.

### 8. Resend webhook

1. In Resend, go to **Webhooks → Add webhook**.
   - Endpoint: `APP_URL/api/resend/webhook`
   - Events: **`email.received`** only
2. Copy the **signing secret** (`whsec_…`) → Vercel `RESEND_WEBHOOK_SECRET` → **redeploy**. Requests with a bad signature get a 400 and save nothing.

### 9. GitHub

**Settings → Branches → Add rule** for `main`:
- Require a pull request before merging
- Require status checks to pass → select **`check`** (the CI job)

Auto-deleting merged branches is already turned on.

### 10. Verification (dev)

Run through these in order:

1. **Sign in:** your admin email signs in with an email link. Request an email link on your computer and open it on your phone: it should sign the phone in. An email that wasn't invited is rejected, and no account appears under Supabase **Authentication → Users**.
2. **Inbound:** from a personal Gmail, email `OUTREACH_FROM`. It shows up in **Inbox** within seconds, with the right sender, subject and body.
3. **Reply:** reply from the app. It arrives in the *same* Gmail conversation. Reply again from Gmail and it lands in the *same* thread in the app.
   - This step also checks whether Resend keeps our custom Message-ID. If the Gmail reply creates a new thread instead, report it: matching by subject is a fallback, but threading should be fixed.
4. **Unsafe HTML:** send an email containing `<script>alert(1)</script>` and `<img src=x onerror=alert(1)>`. Nothing runs.
5. **Notifications:** assign two members to a thread, then reply from Gmail. Both get a "New reply" email with a working link, and nobody else does. On a thread with nobody assigned and no contact owner, only admins are emailed. Replying to a notification creates no thread.
   - **Personal address and one conversation per thread:** as a member, open **Settings** (click your name in the header), enter a personal Gmail and click the emailed link. Reply to their thread from the contact's Gmail twice, and send a reply from the app as someone else: all three notifications arrive at the personal address **in one Gmail conversation**, titled `[TechShare] <thread subject>`. A second thread gets its own conversation.
6. **Safety scan:** start a new email containing a fake SSN (`123-45-6789`). It's blocked for a member, and an admin can override it. A normal email sends without a prompt.
7. **Labels:** create a restricted label with nobody ticked and add it to a thread. A member can't see that thread in the inbox or open its link. Tick them and they can.
8. **Opt-out:** reply `STOP` from Gmail. The contact shows as opted out and the reply box disappears.
9. **Removed member:** deactivate a test member. They see nothing on their next request.
10. **Approval:** on **Members**, set a test member's **Approval** to **Required**. As them, reply to a thread: the reply waits under **Outbox** and nothing reaches Gmail, and admins get an "Approval needed" email. As an admin, **Approve and send** it under **Approvals**: it arrives in Gmail and the thread shows "approved by". **Send back** another one with a note: the author gets the note and their text by email.

---

## Join requests

Anyone can ask to join from the login page ("Ask to join", `/login/request`). Every admin gets an email, and the request shows at the top of **Members** with Approve, Reject, and Reject and block. Approving adds the person as a member and emails them a sign-in link. Rejecting sends nothing. A blocked address can't ask again (the form still says thanks, so the block isn't revealed); unblock it from the list at the bottom of Members. A hidden trap field and a limit of 5 requests per network per hour keep bots out. Signing in still needs a members row, so nobody gets in until an admin approves. Needs migration `0011_access_requests.sql`.

## Member addresses

Each member gets their own address on the mail domain, made from their first name (`james@`, then `james2@` for a second James). Admins can change it on the Members page; leave it empty to use the shared outreach address.

- A new conversation goes out from the sender's address, signed `"James Hou, TechShare"`.
- Replies keep the address the conversation started on, whoever writes them.
- Mail to a member's address lands in the shared inbox and is assigned to them. This still works after they leave, and for an old address after it's renamed (for conversations that started on it).
- Reserved and never a member's address: outreach, notify, no-reply, noreply, postmaster, abuse, admin, info, support, hello. Mail to any other unknown address is dropped.

No DNS or Resend changes are needed: the domain's MX already sends every address to Resend.

## AI agents (MCP)

Volunteers can connect their own AI agent (Claude Code, Claude Desktop, Cursor, or anything that speaks MCP over HTTP) to `APP_URL/api/mcp`. Each person makes a personal access token under **Settings → AI agents**; the token is shown once.

- claude.ai (and other apps that connect with OAuth): Settings → Connectors → Add custom connector → `APP_URL/api/mcp`. The app sends you to `/oauth/authorize` to sign in and click Allow, and gets a token that appears under Settings → AI agents. Only redirects to claude.ai, claude.com and localhost are accepted (`lib/oauth.ts`). Needs migration `0012_oauth.sql`.
- Claude Code: `claude mcp add --transport http techshare APP_URL/api/mcp --header "Authorization: Bearer <token>"`
- Others: an HTTP MCP server with the header `Authorization: Bearer <token>`.

The agent acts as that member: it sees only what they can see, and its emails are signed with their name, go through the safety scan, and wait for approval if theirs do. Tools: `whoami`, `list_threads`, `read_thread`, `list_contacts`, `list_members`, `list_labels`, `send_reply`, `send_email`, `set_thread_status`, `assign_thread`, `label_thread`, `update_contact`. Revoking the token or deactivating the member cuts the agent off immediately. Needs migration `0010_agent_tokens.sql`.

## Part 2: prod (techshareproject.org)

Same steps, with separate projects so dev keeps working for testing:

1. **Supabase:** a new project, `techshare-inbox`. Run all migrations, then do steps 2 and 4. **Don't** reuse the dev database.
3. **Resend:** add `mail.techshareproject.org` (step 5). Whoever manages techshareproject.org's DNS adds the records. Use a separate API key for prod.
4. **Vercel:** a second project, `techshare-inbox`, from the same repo, with prod env vars (step 7). Optionally add a custom domain such as `inbox.techshareproject.org`, and use that as `APP_URL`.
5. **Resend webhook** for the prod URL (step 8).
6. Run the **verification** again (step 10).

Both Vercel projects deploy from `main`. A merged PR goes live on both.

---

## Adding a database change later

New migrations go in `supabase/migrations/NNNN_name.sql`. After merging, apply to **each** Supabase project (`npx supabase link --project-ref … && npx supabase db push`, or paste into SQL Editor). CI checks the migrations with an in-memory Postgres (PGlite), but it can't apply them to your projects.

---

## Local development

Needs Node 24 and Docker running.

```bash
npm ci
npx supabase start          # local stack on ports 553xx (API 55321, DB 55322, Studio 55323, Mailpit 55324)
npx supabase status         # copy the publishable + secret keys
cp .env.example .env.local  # fill in: http://127.0.0.1:55321 and the keys above
npx supabase db reset       # applies every migration to the local DB
```

`.env.local` for fully offline testing:

```bash
RESEND_API_KEY=re_local_placeholder
RESEND_WEBHOOK_SECRET=whsec_Y2k=
RESEND_BASE_URL=http://127.0.0.1:4555        # fake Resend
GEMINI_API_KEYS=quota-1,good-1               # "quota-*" keys simulate an exhausted key
GEMINI_BASE_URL=http://127.0.0.1:4556        # fake Gemini
MAIL_DOMAIN=mail.example.com
OUTREACH_FROM=outreach@mail.example.com
ORG_MAILING_ADDRESS="TechShare Project (local dev), 123 Main St, City, ST 00000"
APP_URL=http://localhost:3000
```

Then, in separate terminals:

```bash
node scripts/mock-resend.mjs resend-calls.jsonl mock-fixtures   # logs every "sent" email
node scripts/mock-gemini.mjs gemini-calls.jsonl                 # WARNME / BLOCKME in a body force a verdict
npm run dev
```

- Add yourself as admin in Studio (`http://127.0.0.1:55323`, SQL editor) with the insert from step 4.
- Sign in with an email link. The email arrives in Mailpit at `http://127.0.0.1:55324`.
- To simulate inbound mail, put `mock-fixtures/<id>.json` (fields: `from`, `to`, `subject`, `text`, `html`, `headers`, `message_id`) and POST a signed `email.received` webhook for `<id>`.

Checks (same as CI): `npm run lint && npm run typecheck && npm test && npm run build`.
Don't run `npm run build` while `npm run dev` is running: they share `.next/` and the dev server breaks until restarted.

**Keep this folder out of iCloud.** If your Desktop syncs to iCloud, keep the repo in a `*.nosync` folder, and clone it there fresh rather than moving it in. A moved folder can keep losing files while iCloud catches up.

---

## Environment variable reference

| Variable | Where | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | all | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | all | safe in the browser; RLS protects data |
| `SUPABASE_SECRET_KEY` | all | server only; bypasses RLS (webhook, notifications) |
| `RESEND_API_KEY` | all | **full access** (reads received mail) |
| `RESEND_WEBHOOK_SECRET` | all | from the Resend webhook |
| `MAIL_DOMAIN` | all | `mail.<domain>`; used for Message-IDs and `notify@` |
| `OUTREACH_FROM` | all | the shared address; members and groups get their own on the same domain |
| `ORG_MAILING_ADDRESS` | all | email footer |
| `APP_URL` | all | links in notifications, auth redirects |
| `GEMINI_API_KEYS` | all | comma-separated free keys |
| `GEMINI_MODEL` | optional | default `gemini-3.1-flash-lite` |
| `AI_GATEWAY_API_KEY` | optional | Vercel AI Gateway key; the scan uses it first |
| `AI_GATEWAY_MODEL` | optional | default `amazon/ergo-1.0` |
| `RESEND_BASE_URL` | local only | fake Resend |
| `GEMINI_BASE_URL` | local only | fake Gemini |

## Ongoing

- **People:** invite volunteers from **Members** using the exact email they'll sign in with. **Remove** cuts off access straight away.
- **Labels:** an admin can hide sensitive threads with restricted labels.
- **Notifications:** each member can send theirs to a personal address under **Settings** (confirmed by an emailed link; nobody else, admins included, can see it). They hear about new replies on their threads, a teammate emailing their contact, and being assigned.
- **Approval:** set a member's **Approval** to **Required** (on **Members**, or when inviting them) and every email they write waits under **Approvals** until an admin sends it or sends it back. Good for new volunteers. Admins are emailed when something is waiting.
- **Watch** Resend → **Logs / Metrics** for bounces and spam complaints. A high complaint rate can get the domain suspended.
- **Rotate keys** if one leaks: in Resend, Supabase or Gemini, then update Vercel and redeploy.
