-- Ekwo OS — the schema this release defines is 0.36.0.
--
-- `ekwo_schema_version()` is the one place the number lives, and a migration
-- is the only thing that moves it. A database then answers for the files it
-- has actually run rather than for what somebody believed it had run: the
-- column default and `init_instance()` both call this function, so a fresh
-- install records the new number without a second edit, and `ekwo migrate`
-- reads it back onto `instance.schema_version` for a database that was
-- installed at an older one.
--
-- No 0.35.0 was ever released: this migration follows 0.34.0 directly.
-- Between 0.34.0 and here, additive migrations only:
--
-- - `20261209070000_reporting_bank_lines` adds the view
--   `reporting_bank_lines`;
-- - `20261210070000_reporting_document_lines` adds the view
--   `reporting_document_lines`;
-- - `20261211070000_reporting_open_amounts` adds two columns at the end of
--   the view `reporting_entry_lines`, `due_date` and `amount_open`, and
--   leaves its other columns, filter and grants unchanged;
-- - `20261212070000_documents_are_counted_by_month` adds
--   `document_counts_by_month()`;
-- - the module `contracts` adds `contracts.counts_by_month()`
--   (`20261212070100_contracts_counted_by_month`) and
--   `contracts.recurring_revenue()`
--   (`20261212071000_contracts_recurring_revenue`), and redefines the
--   function of the trigger `contracts.complete_contract()`, which now
--   refuses a contract written into a state that is over with no end date
--   (`20261212090000_contracts_an_ended_contract_carries_its_end`).
--
-- The packages read none of the new views, and call
-- `document_counts_by_month()` only on a schema that has it
-- (`SCHEMA_FEATURES.document_counts`), so the floor of `ekwo-os`,
-- `@ekwo-ai/core` and `@ekwo-ai/mcp` stays at 0.19.0.

create or replace function ekwo_schema_version()
returns text
language sql
immutable
as $$
  select '0.36.0'::text;
$$;

comment on function ekwo_schema_version() is
  'Schema version of the installed release. Bumped by a migration, never by hand.';

-- `create or replace` keeps the privileges the function already had, and the
-- revoke is what every file of this directory ends with.
revoke execute on all functions in schema ekwo from public;
grant execute on function ekwo_schema_version() to authenticated, service_role;
