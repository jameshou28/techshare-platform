-- One-line preview of each message for the inbox, computed once on insert.
-- (Postgres takes a regex's greediness from its first quantifier, so each lazy pattern starts with .*?)
-- Plain text if there is any, otherwise the HTML with <style>/<script> blocks and tags removed.
alter table messages add column snippet text generated always as (
  left(trim(regexp_replace(
    replace(replace(
      coalesce(nullif(trim(text), ''),
        regexp_replace(regexp_replace(regexp_replace(coalesce(html, ''),
          '<style.*?</style>', ' ', 'gi'), '<script.*?</script>', ' ', 'gi'), '<[^>]*>', ' ', 'g')),
      '&nbsp;', ' '), '&amp;', '&'),
    '\s+', ' ', 'g')), 200)
) stored;
