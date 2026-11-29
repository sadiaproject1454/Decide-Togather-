-- ============================================================================
-- Feature Enhancement: Multiple Source URLs in Evidence Management
-- Migrates public.evidence from single source_url (text) to source_urls (text[])
-- while preserving all existing rows, foreign keys, RLS policies, and indexes.
-- ============================================================================

-- 1. Immutable validation helper for CHECK constraint on source_urls (max 10, http/https, trimmed, unique)
create or replace function private.are_valid_evidence_source_urls(urls text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select urls is not null
    and (array_ndims(urls) is null or array_ndims(urls) = 1)
    and coalesce(cardinality(urls), 0) <= 10
    and not exists (
      select 1
      from unnest(urls) as u
      where u is null
         or btrim(u) <> u
         or char_length(u) = 0
         or char_length(u) > 500
         or u !~* '^https?://[^[:space:]]+'
    )
    and (
      select count(distinct u)
      from unnest(urls) as u
    ) = coalesce(cardinality(urls), 0);
$$;

revoke all on function private.are_valid_evidence_source_urls(text[]) from public, anon;
grant execute on function private.are_valid_evidence_source_urls(text[]) to authenticated;

-- 2. Add source_urls column safely if it does not already exist
alter table public.evidence
  add column if not exists source_urls text[] not null default '{}';

-- 3. Backfill existing single source_url values into source_urls without losing data
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'evidence'
      and column_name = 'source_url'
  ) then
    update public.evidence
    set source_urls = case
      when source_url is not null
           and btrim(source_url) ~* '^https?://[^[:space:]]+'
           and char_length(btrim(source_url)) <= 500
        then array[btrim(source_url)]
      else '{}'
    end
    where cardinality(source_urls) = 0;

    -- 4. Drop legacy single source_url column & its constraint so no duplicate column remains
    alter table public.evidence
      drop constraint if exists evidence_source_url_check;
    alter table public.evidence
      drop column source_url;
  end if;
end $$;

-- 5. Enforce DB-level constraint on source_urls
alter table public.evidence
  drop constraint if exists evidence_source_urls_valid_check;
alter table public.evidence
  add constraint evidence_source_urls_valid_check
  check (private.are_valid_evidence_source_urls(source_urls));
