-- 0097_ifa_documents.sql
--
-- Individual Flexibility Agreements (IFAs). Until now these were signed on
-- paper. From this year each staff member's IFA is uploaded as its own PDF and
-- signed and countersigned in the portal the same way an employment contract
-- is: employee signature, then employer countersignature, then a signed copy
-- (original pages plus an execution page).
--
-- An IFA is a contract-shaped record (one PDF per person, two signature slots,
-- signed copy), so it lives on the contracts table with a kind column rather
-- than a parallel table. That keeps every existing rule intact with no new
-- policy or function to get wrong: contracts_select / contracts_write,
-- documents_select / documents_write for the original, signature and
-- signed_copy documents, sign_own_contract, countersign_contract,
-- set_contract_signed_copy, and the self-countersign block all apply to an IFA
-- exactly as they do to a contract.
--
-- An IFA has no fixed period or renewal run-up: it is stored with
-- period_type = 'no_fixed_period' (no duration, no expiry), and start_date is
-- the date of the agreement.

alter table public.contracts
  add column kind text not null default 'contract'
    check (kind in ('contract', 'ifa'));

comment on column public.contracts.kind is
  'contract = employment contract (renewal rules apply). ifa = Individual Flexibility Agreement: same two-signature flow, never expires, and sits alongside the active contract instead of replacing it.';

-- Uploading a new document supersedes only the earlier active one of the SAME
-- kind. Without this, uploading an IFA would retire the person's employment
-- contract (and the other way round).
create or replace function public.supersede_prior_contracts()
returns trigger language plpgsql set search_path = '' as $$
begin
  update public.contracts
    set superseded_at = now()
  where profile_id = new.profile_id
    and id <> new.id
    and kind = new.kind
    and superseded_at is null;
  return new;
end $$;

create index contracts_profile_kind_idx on public.contracts (profile_id, kind);
