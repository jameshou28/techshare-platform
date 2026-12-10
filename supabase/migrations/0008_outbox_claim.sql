-- An approval claims its draft before sending ('sending'), so a "send back", a withdraw or a second
-- approval can't act on it mid-send. claimed_at lets a claim left behind by a crashed attempt be taken over.
alter type outbox_status add value 'sending';
alter table outbox add column claimed_at timestamptz;
