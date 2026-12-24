-- Trash: an admin's deleted conversations stay here until they're restored or deleted forever. Null = not in Trash.
alter table threads add column deleted_at timestamptz;

-- As in 0003, and a trashed thread is hidden from everyone but admins. Messages, labels, assignees, drafts and
-- notifications all check this function, so they're hidden with it.
create or replace function member_can_see(t uuid, m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from members
    where id = m and active and (role = 'admin' or (
      not exists (select 1 from threads where id = t and deleted_at is not null)
      and not exists (
        select 1 from thread_labels tl join labels l on l.id = tl.label_id
        where tl.thread_id = t and l.restricted
          and not exists (select 1 from label_access la where la.label_id = l.id and la.member_id = m)
      )
    ))
  )
$$;

-- Only admins move threads to Trash. (Members can't restore one either: they can't see it to update it.)
grant update (deleted_at) on threads to authenticated;
drop policy threads_edit on threads;
create policy threads_edit on threads for update to authenticated
  using ((select is_admin()) or member_can_see(id, (select current_member_id())))
  with check ((select is_admin()) or (deleted_at is null and member_can_see(id, (select current_member_id()))));
