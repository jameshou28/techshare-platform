-- TechShare outreach inbox: schema, access rules, auth hooks.

create type member_role as enum ('admin', 'member');
create type contact_stage as enum ('new', 'contacted', 'replied', 'meeting', 'partner', 'declined');
create type thread_status as enum ('open', 'waiting', 'done');
create type message_direction as enum ('in', 'out');

create table members (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  user_id uuid unique references auth.users (id) on delete set null, -- null until first login
  name text,
  role member_role not null default 'member',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table contacts (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  org_name text,
  stage contact_stage not null default 'new',
  owner_id uuid references members (id) on delete set null,
  notes text,
  opted_out boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table threads (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references contacts (id) on delete cascade,
  subject text not null default '',
  status thread_status not null default 'open',
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index threads_last_message_idx on threads (last_message_at desc);
create index threads_contact_idx on threads (contact_id);

create table thread_assignees (
  thread_id uuid not null references threads (id) on delete cascade,
  member_id uuid not null references members (id) on delete cascade,
  primary key (thread_id, member_id)
);
create index thread_assignees_member_idx on thread_assignees (member_id);

create table messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references threads (id) on delete cascade,
  direction message_direction not null,
  resend_email_id text unique, -- dedupes webhook retries
  message_id_header text,
  in_reply_to text,
  from_addr text not null,
  to_addrs text[] not null default '{}',
  subject text not null default '',
  html text,
  text text,
  attachments jsonb not null default '[]', -- metadata only; files stay in Resend
  sent_by uuid references members (id) on delete set null, -- null for inbound
  created_at timestamptz not null default now()
);
create index messages_thread_idx on messages (thread_id, created_at);
create index messages_message_id_idx on messages (message_id_header);

-- ---------- access helpers ----------
create function current_member_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from members where user_id = auth.uid() and active
$$;

create function is_member() returns boolean
language sql stable as $$ select current_member_id() is not null $$;

create function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where user_id = auth.uid() and active and role = 'admin')
$$;

-- ---------- row-level security ----------
alter table members enable row level security;
alter table contacts enable row level security;
alter table threads enable row level security;
alter table thread_assignees enable row level security;
alter table messages enable row level security;

create policy members_read on members for select to authenticated using (is_member());
create policy members_admin_write on members for all to authenticated using (is_admin()) with check (is_admin());

create policy contacts_rw on contacts for all to authenticated using (is_member()) with check (is_member());
create policy threads_rw on threads for all to authenticated using (is_member()) with check (is_member());
create policy assignees_rw on thread_assignees for all to authenticated using (is_member()) with check (is_member());
create policy messages_rw on messages for all to authenticated using (is_member()) with check (is_member());

-- ---------- auth: invite-only + link login to member ----------
-- Wire up in Dashboard → Authentication → Hooks → "Before User Created" → public.hook_invite_only.
create function hook_invite_only(event jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from members where email = lower(event->'user'->>'email') and active) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'This email has not been invited. Ask a TechShare admin for access.'));
end $$;
grant execute on function hook_invite_only to supabase_auth_admin;
revoke execute on function hook_invite_only from authenticated, anon, public;

create function link_member_on_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update members set user_id = new.id where email = lower(new.email) and user_id is null;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function link_member_on_signup();
