-- Personal access tokens for volunteers' AI agents (the MCP endpoint at /api/mcp).

-- A token acts as its member: the server looks it up by hash (service role), then works under that member's
-- own session, so RLS and the member's approval setting apply exactly as in the app. Only the hash is stored;
-- the token is shown once when it's made. A member sees and revokes their own; only the server creates them.
create table api_tokens (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members (id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index api_tokens_member_idx on api_tokens (member_id);

alter table api_tokens enable row level security;
create policy api_tokens_own on api_tokens for select to authenticated using (member_id = (select current_member_id()));
create policy api_tokens_revoke on api_tokens for delete to authenticated using (member_id = (select current_member_id()));
