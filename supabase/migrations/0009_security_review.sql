-- Fixes from the full security review (2026-12-10), plus every policy rewritten so it runs fast.
-- Performance: Postgres evaluates a function call in a policy once per row, but a (select …) once per
-- query. current_member_id(), is_member() and is_admin() don't depend on the row, so they're wrapped,
-- and admins skip the per-thread label check.

-- ---------- columns members may change ----------
-- Contacts: not email. Renaming an opted-out contact freed its address for a fresh contact without the
-- opt-out, and renaming any contact redirected later replies. Threads: only status and timing, so a reply
-- waiting for approval can't be moved to another contact before an admin approves it.
revoke update on contacts from authenticated;
grant update (org_name, stage, owner_id, notes, updated_at) on contacts to authenticated;
revoke update on threads from authenticated;
grant update (status, last_message_at) on threads to authenticated;

-- A contact with mail history can't be deleted: it would take the history and the opt-out with it.
alter table threads drop constraint threads_contact_id_fkey,
  add constraint threads_contact_id_fkey foreign key (contact_id) references contacts (id) on delete restrict;

create index contacts_updated_idx on contacts (updated_at desc);

-- ---------- policies, rewritten ----------
drop policy members_read on members;
drop policy members_admin_write on members;
create policy members_read on members for select to authenticated using ((select is_member()));
create policy members_admin_write on members for all to authenticated using ((select is_admin())) with check ((select is_admin()));

drop policy contacts_read on contacts;
drop policy contacts_add on contacts;
drop policy contacts_edit on contacts;
drop policy contacts_delete on contacts;
-- No insert policy for contacts or threads: the server creates them (service role) when it records a sent email.
create policy contacts_read on contacts for select to authenticated using ((select is_member()));
create policy contacts_edit on contacts for update to authenticated using ((select is_member())) with check ((select is_member()));
create policy contacts_delete on contacts for delete to authenticated using ((select is_admin()));

drop policy threads_read on threads;
drop policy threads_add on threads;
drop policy threads_edit on threads;
drop policy threads_delete on threads;
create policy threads_read on threads for select to authenticated
  using ((select is_admin()) or member_can_see(id, (select current_member_id())));
create policy threads_edit on threads for update to authenticated
  using ((select is_admin()) or member_can_see(id, (select current_member_id())))
  with check ((select is_admin()) or member_can_see(id, (select current_member_id())));
create policy threads_delete on threads for delete to authenticated using ((select is_admin()));

-- Messages: read-only for members. The server records sent mail (service role) once Resend accepts it,
-- so nobody can insert a fake "sent" record, blame someone else for a scan override, or plant a
-- Message-ID that pulls a hidden thread's replies somewhere else.
drop policy messages_read on messages;
drop policy messages_add on messages;
create policy messages_read on messages for select to authenticated
  using ((select is_admin()) or member_can_see(thread_id, (select current_member_id())));

drop policy assignees_rw on thread_assignees;
create policy assignees_rw on thread_assignees for all to authenticated
  using ((select is_admin()) or member_can_see(thread_id, (select current_member_id())))
  with check (((select is_admin()) or member_can_see(thread_id, (select current_member_id()))) and member_can_see(thread_id, member_id));

drop policy labels_read on labels;
drop policy labels_admin_write on labels;
create policy labels_read on labels for select to authenticated using ((select is_member()));
create policy labels_admin_write on labels for all to authenticated using ((select is_admin())) with check ((select is_admin()));

drop policy label_access_read on label_access;
drop policy label_access_admin_write on label_access;
create policy label_access_read on label_access for select to authenticated using ((select is_member()));
create policy label_access_admin_write on label_access for all to authenticated using ((select is_admin())) with check ((select is_admin()));

drop policy thread_labels_read on thread_labels;
drop policy thread_labels_add on thread_labels;
drop policy thread_labels_remove on thread_labels;
create policy thread_labels_read on thread_labels for select to authenticated
  using ((select is_admin()) or member_can_see(thread_id, (select current_member_id())));
create policy thread_labels_add on thread_labels for insert to authenticated
  with check ((select is_admin()) or (member_can_see(thread_id, (select current_member_id()))
    and not exists (select 1 from labels where id = label_id and restricted)));
create policy thread_labels_remove on thread_labels for delete to authenticated
  using ((select is_admin()) or (member_can_see(thread_id, (select current_member_id()))
    and not exists (select 1 from labels where id = label_id and restricted)));

drop policy outbox_read on outbox;
drop policy outbox_review on outbox;
drop policy outbox_remove on outbox;
create policy outbox_read on outbox for select to authenticated
  using ((select is_admin()) or (author_id = (select current_member_id())
    and (thread_id is null or member_can_see(thread_id, (select current_member_id())))));
create policy outbox_review on outbox for update to authenticated using ((select is_admin())) with check ((select is_admin()));
-- An author can't withdraw a draft while an approval is sending it.
create policy outbox_remove on outbox for delete to authenticated
  using ((select is_admin()) or (author_id = (select current_member_id()) and status in ('pending', 'rejected')));

drop policy notify_prefs_own on notify_prefs;
create policy notify_prefs_own on notify_prefs for select to authenticated using (member_id = (select current_member_id()));

-- ---------- no passwords ----------
-- This app signs in with Google or an email link only. A stranger could otherwise sign up an invited
-- address with a password before its owner's first sign-in, and keep that password once the owner
-- confirms the address. So the first confirmation clears any password. Supabase stores a random one for
-- email-link sign-ups, which nobody knows, so clearing it changes nothing for real users.
-- Keep "Confirm email" on in Supabase: an unconfirmed account can't use its password to sign in.
create function clear_password_on_confirm() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    new.encrypted_password := '';
  end if;
  return new;
end $$;
create trigger clear_password_on_confirm before update of email_confirmed_at on auth.users
  for each row execute function clear_password_on_confirm();
revoke execute on function clear_password_on_confirm from anon, authenticated, public;
