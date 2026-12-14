-- People asking to join from the login page. Signing in still needs a members row (hook_invite_only), so nobody
-- gets in until an admin approves their request. A blocked address can't ask again: its requests are dropped
-- quietly (the form looks the same either way, so the block isn't revealed).
create type access_request_status as enum ('pending', 'approved', 'rejected', 'blocked');

create table access_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email)),
  name text not null check (length(name) between 1 and 80),
  note text check (length(note) <= 500),
  status access_request_status not null default 'pending',
  ip_hash text,                                   -- sha256 of the requester's IP, for the per-network limit
  created_at timestamptz not null default now(),
  reviewed_by uuid references members (id) on delete set null,
  reviewed_at timestamptz
);
create unique index access_requests_one_pending on access_requests (email) where status = 'pending';
create index access_requests_ip_idx on access_requests (ip_hash, created_at);

-- Only the server creates requests (the public form, service role). Admins read and decide.
alter table access_requests enable row level security;
create policy access_requests_admin_read on access_requests for select to authenticated using ((select is_admin()));
create policy access_requests_admin_review on access_requests for update to authenticated
  using ((select is_admin())) with check ((select is_admin()));
