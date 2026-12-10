-- Admin approval of outgoing mail.

-- ---------- approval ----------
-- An admin can make a member's emails wait for an admin's OK before they go out. Admins never wait.
alter table members add column needs_approval boolean not null default false;

create type outbox_status as enum ('pending', 'rejected');

-- Emails waiting for an admin. An approved one is sent, recorded in messages, and deleted from here.
-- The server inserts rows (service role) after checking and scanning the draft, so a member can't
-- queue a draft with a made-up scan result.
create table outbox (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references members (id) on delete cascade,
  thread_id uuid references threads (id) on delete cascade, -- a reply; null starts a new conversation
  to_addr text not null,
  org_name text,                                            -- new conversations only
  subject text not null,
  body text not null,                                       -- as written; the footer is added when sent
  scan jsonb not null,                                      -- not "ok" means the author chose "send anyway"
  status outbox_status not null default 'pending',
  error text,                                               -- why the last approval attempt failed
  reviewed_by uuid references members (id) on delete set null,
  review_note text,
  created_at timestamptz not null default now()
);
create index outbox_status_idx on outbox (status, created_at);
create index outbox_thread_idx on outbox (thread_id);

alter table messages add column approved_by uuid references members (id) on delete set null;

alter table outbox enable row level security;
-- Authors see their own drafts, admins see all, and only while they can see the thread.
create policy outbox_read on outbox for select to authenticated
  using ((author_id = current_member_id() or is_admin()) and (thread_id is null or can_see_thread(thread_id)));
-- Only admins review (send back, record a failed attempt).
create policy outbox_review on outbox for update to authenticated using (is_admin()) with check (is_admin());
-- Authors withdraw or dismiss their own; admins clear sent ones.
create policy outbox_remove on outbox for delete to authenticated using (author_id = current_member_id() or is_admin());
