-- 0098_other_agreements.sql
--
-- Generalises 0097. The second kind of document on the contracts table is not
-- only an IFA: it is any "other countersigned agreement" (IFA, training
-- agreement, study assistance agreement and so on), so kind 'ifa' becomes
-- 'other' and each row carries its own title.
--
-- Differences from an employment contract:
--   - a person can hold several active ones at once (no supersede trigger), so
--     uploading a new IFA does not retire a different agreement;
--   - no period, expiry or renewal (stored as no_fixed_period);
--   - may be an archive-only record of a document signed on paper before the
--     portal (signed_on_paper). Those are stored already superseded, so every
--     "active" query, reminder, countersign queue and outstanding count ignores
--     them, the signing functions refuse them, and they only ever show in the
--     Archived list to the staff member and to admins and HR managers.

alter table public.contracts drop constraint if exists contracts_kind_check;

update public.contracts set kind = 'other' where kind = 'ifa';

alter table public.contracts
  add column title text,
  add column signed_on_paper boolean not null default false;

-- Any row already migrated from 0097's 'ifa' kind needs a title.
update public.contracts
  set title = 'Individual Flexibility Agreement (IFA)'
  where kind = 'other' and title is null;

alter table public.contracts
  add constraint contracts_kind_check check (kind in ('contract', 'other')),
  add constraint contracts_other_needs_title check (
    kind <> 'other' or length(btrim(coalesce(title, ''))) > 0
  ),
  add constraint contracts_paper_is_archived check (
    not signed_on_paper or superseded_at is not null
  );

comment on column public.contracts.kind is
  'contract = employment contract (renewal rules apply, one active at a time). other = any other countersigned agreement (IFA etc.): same two-signature flow, never expires, several can be active at once.';
comment on column public.contracts.title is
  'Name of the agreement. Required when kind = other.';
comment on column public.contracts.signed_on_paper is
  'Archive-only record of a document signed on paper before the portal. Always stored superseded, never active, never prompts anyone to sign.';

-- Only an employment contract supersedes an earlier one. 'other' agreements
-- coexist; a replaced one is retired by hand (or archived on upload).
create or replace function public.supersede_prior_contracts()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind = 'contract' then
    update public.contracts
      set superseded_at = now()
    where profile_id = new.profile_id
      and id <> new.id
      and kind = 'contract'
      and superseded_at is null;
  end if;
  return new;
end $$;
