-- Outgoing-mail scan: what the scan said about each sent message, and who chose to send anyway.
alter table messages
  add column scan jsonb, -- { verdict, findings[], source }; null for inbound
  add column scan_override_by uuid references members (id) on delete set null;
