-- Personal addresses for notifications, and one email conversation per thread in each member's inbox.

-- Where a member's notifications go. Kept out of `members`, which every member can read, so personal
-- addresses stay private. A member reads their own row; only the server writes (service role), so an
-- address can't be marked confirmed without the emailed link.
create table notify_prefs (
  member_id uuid primary key references members (id) on delete cascade,
  email text check (email = lower(email)),                 -- confirmed personal address; null = the sign-in email
  pending_email text check (pending_email = lower(pending_email)),
  token_hash text unique,                                  -- sha256 of the token in the confirmation link
  token_expires_at timestamptz
);

-- Every thread notification sent. The next one about the same thread replies to these
-- (In-Reply-To / References), so mail apps show one conversation per thread.
create table notifications (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references threads (id) on delete cascade,
  member_id uuid not null references members (id) on delete cascade,
  message_id text not null,
  created_at timestamptz not null default now()
);
create index notifications_chain_idx on notifications (thread_id, member_id, created_at);

alter table notify_prefs enable row level security;
alter table notifications enable row level security;
create policy notify_prefs_own on notify_prefs for select to authenticated using (member_id = current_member_id());
-- notifications: no policies; only the server reads and writes it.
