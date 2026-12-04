-- Labels, and admin-controlled view access through restricted labels.
-- Rule: admins see every thread. A member sees a thread unless it carries a restricted
-- label whose access list doesn't include them. Restricted + empty list = admins only.

create table labels (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  color text not null default 'gray',
  restricted boolean not null default false,
  created_at timestamptz not null default now()
);

create table thread_labels (
  thread_id uuid not null references threads (id) on delete cascade,
  label_id uuid not null references labels (id) on delete cascade,
  primary key (thread_id, label_id)
);
create index thread_labels_label_idx on thread_labels (label_id);

create table label_access (
  label_id uuid not null references labels (id) on delete cascade,
  member_id uuid not null references members (id) on delete cascade,
  primary key (label_id, member_id)
);

-- security definer: reads thread_labels/label_access without going back through their own RLS.
create function member_can_see(t uuid, m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from members
    where id = m and active and (role = 'admin' or not exists (
      select 1 from thread_labels tl join labels l on l.id = tl.label_id
      where tl.thread_id = t and l.restricted
        and not exists (select 1 from label_access la where la.label_id = l.id and la.member_id = m)
    ))
  )
$$;

create function can_see_thread(t uuid) returns boolean
language sql stable as $$ select member_can_see(t, current_member_id()) $$;

-- Active members who can see the thread: assignee pickers and notifications use this.
create function thread_viewers(t uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from members where member_can_see(t, id)
$$;
revoke execute on function member_can_see, thread_viewers from anon, public;
grant execute on function member_can_see, thread_viewers to authenticated, service_role;

-- ---------- RLS ----------
drop policy threads_rw on threads;
drop policy assignees_rw on thread_assignees;
drop policy messages_rw on messages;

create policy threads_rw on threads for all to authenticated
  using (can_see_thread(id)) with check (can_see_thread(id));
create policy messages_rw on messages for all to authenticated
  using (can_see_thread(thread_id)) with check (can_see_thread(thread_id));
-- Nobody can be assigned to a thread they can't see.
create policy assignees_rw on thread_assignees for all to authenticated
  using (can_see_thread(thread_id))
  with check (can_see_thread(thread_id) and member_can_see(thread_id, member_id));

alter table labels enable row level security;
alter table label_access enable row level security;
alter table thread_labels enable row level security;

create policy labels_read on labels for select to authenticated using (is_member());
create policy labels_admin_write on labels for all to authenticated using (is_admin()) with check (is_admin());
create policy label_access_read on label_access for select to authenticated using (is_member());
create policy label_access_admin_write on label_access for all to authenticated using (is_admin()) with check (is_admin());

-- Members may tag with unrestricted labels; only admins add or remove restricted ones
-- (otherwise a member could hide a thread from others, or lift a restriction).
create policy thread_labels_read on thread_labels for select to authenticated using (can_see_thread(thread_id));
create policy thread_labels_add on thread_labels for insert to authenticated
  with check (can_see_thread(thread_id) and (is_admin() or not exists (select 1 from labels where id = label_id and restricted)));
create policy thread_labels_remove on thread_labels for delete to authenticated
  using (can_see_thread(thread_id) and (is_admin() or not exists (select 1 from labels where id = label_id and restricted)));
