-- Admin addresses on the root domain (james@techshareproject.org), for signing up to services. Their mail holds
-- sign-in codes and password resets, so only admins ever see it. Set by the server when it creates the thread
-- (lib/inbound.ts); members have no insert on threads and no update on this column.
alter table threads add column admin_only boolean not null default false;

-- As in 0017, plus admin_only. A flag on the thread, not a restricted label, so no label change can expose it.
create or replace function member_can_see(t uuid, m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from members
    where id = m and active and (role = 'admin' or (
      not exists (select 1 from threads where id = t and (deleted_at is not null or admin_only))
      and not exists (
        select 1 from thread_labels tl join labels l on l.id = tl.label_id
        where tl.thread_id = t and l.restricted
          and not exists (select 1 from label_access la where la.label_id = l.id and la.member_id = m)
      )
    ))
  )
$$;
