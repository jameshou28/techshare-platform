-- Several recipients per email: more To addresses, Cc and Bcc. The thread's contact stays the first To.
-- messages.to_addrs already holds every To; inbound mail now keeps its Cc too, so a reply can include them.
alter table messages
  add column cc_addrs text[] not null default '{}',
  add column bcc_addrs text[] not null default '{}';

-- A waiting email keeps the extra recipients its author chose (to_addr is still the contact).
alter table outbox
  add column also_to text[] not null default '{}',
  add column cc_addrs text[] not null default '{}',
  add column bcc_addrs text[] not null default '{}';
