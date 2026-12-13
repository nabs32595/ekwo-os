-- Ekwo — the `contracts` module: the contracts counted by state, and the
-- parties with a contract in force in each month.
--
-- A steering screen says how many customers a company has under contract,
-- and how many it had each month. Read through `list_contracts()`, that is
-- every contract downloaded — fifty by default, five hundred at most on a
-- screen — and its dates read in a browser, so that a company with more
-- contracts than the list gives was counted short, and an agent could not ask
-- it at all. `contracts.counts_by_month()` counts in the database, every
-- contract, as the caller.
--
-- **Two readings in the rows of one function**, each row in the shape of
-- `financial_analysis_by_month()` — `month`, `period_from`, `period_to`,
-- `aggregate`, `amount` — with the side (`direction`) and the `state` beside
-- it:
--
-- - **As the module holds them, today.** `contracts`: how many contracts of
--   each side are in each state; `contacts`: how many distinct parties those
--   contracts name — on the sale side, the customers by contract state. These
--   rows have no month: a state is today's, and the module keeps no history
--   of it. A state with no contract has no row.
-- - **Month by month.** `contacts_in_force`: for every calendar month the
--   range touches — the first read from `p_from`, the last to `p_to`, as
--   `financial_analysis_by_month()` reads them — and for each side, how many
--   distinct parties have a contract in force on at least one day of it. One
--   row per month and side, 0 where there is none, so that every month has a
--   point. On the sale side, these are the active customers of a company
--   whose contracts module is on.
--
-- **In force.** A contract is in force from the day it starts — the day it
-- was signed where it names no start — to the day it ends, both included:
--
-- - one still being agreed (`draft`, `sent`, `negotiation`) or `cancelled`
--   never was;
-- - one running (`signed`, `active`) with no end, or renewed tacitly, runs
--   on: the end it names is the end of a term the next one follows, until
--   notice is given — as `contracts.deadlines` reads it;
-- - one over (`expired`, `terminated`) was in force until its end, and one
--   over with no end written does not say when it stopped, so it is in force
--   in no month;
-- - **one that names neither a start nor a signature** does not say when it
--   began, so it is in force in no month. It is still counted in its state.
--   The module writes the day of signature on every contract that reaches
--   `signed` without one, so it is a contract over that was written over
--   directly, or still being agreed.
--
-- That definition is written once, in `contracts.in_force_span()`, so that
-- every reading of the module that asks whether a contract was in force on a
-- day — the parties counted here, the recurring revenue of its contracts —
-- gives the same answer.
--
-- `contracts.require()` answers first, by name: the module off for the
-- company, or the caller without `contracts.read`. The function is
-- `security invoker`, and the policies of `contracts.contracts` decide every
-- row. Nothing is limited: every contract of the company is counted.
--
-- Additive: two functions and their grants. No table, no column, no index.

create function contracts.in_force_span(p_contract contracts.contracts)
returns daterange
language sql
immutable
as $$
  -- The days a contract was in force, both ends included; an open upper end
  -- runs on. Null where it never was, or does not say when.
  select case
           when contracts.state_rank(p_contract.state) < contracts.state_rank('signed')
             or p_contract.state = 'cancelled'
             or coalesce(p_contract.starts_on, p_contract.signed_on) is null
             or (p_contract.state not in ('signed', 'active') and p_contract.ends_on is null)
             -- Running and renewed tacitly, it runs on; otherwise it ends on
             -- its end, and an end before its first day is no day at all.
             or (not (p_contract.state in ('signed', 'active') and p_contract.renewal = 'tacit')
                 and p_contract.ends_on < coalesce(p_contract.starts_on, p_contract.signed_on))
             then null
           else daterange(coalesce(p_contract.starts_on, p_contract.signed_on),
                          case when p_contract.state in ('signed', 'active') and p_contract.renewal = 'tacit' then null
                               else p_contract.ends_on end,
                          '[]')
         end;
$$;

comment on function contracts.in_force_span(contracts.contracts) is
  'The days a contract is in force, both ends included, as a daterange: from starts_on, or signed_on where there is no start, to ends_on; running (signed, active) with no end or renewed tacitly, the range is open and it runs on. Null where it never was in force or does not say when: still being agreed (draft, sent, negotiation), cancelled, over (expired, terminated) with no end, or with neither a start nor a signature. The one definition of in force the readings of the module share.';

create function contracts.counts_by_month(
  p_company_id uuid,
  p_from       date,
  p_to         date
)
returns table (
  month       date,
  period_from date,
  period_to   date,
  aggregate   text,
  direction   text,
  state       text,
  amount      integer
)
language plpgsql
stable
set search_path = contracts, ekwo, pg_temp
as $$
#variable_conflict use_column
begin
  perform contracts.require(p_company_id, 'contracts.read', 'counting the contracts');
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'contracts_invalid_period: contracts are counted over a period from its first day to its last, and % to % is not one',
      coalesce(p_from::text, 'nothing'), coalesce(p_to::text, 'nothing')
      using errcode = '22023';
  end if;

  return query
    with mine as (
      select c.direction::text as direction, c.state, c.contact_id, contracts.in_force_span(c) as term
        from contracts.contracts c
       where c.company_id = p_company_id
    ),
    months as (
      select g.day::date as month,
             greatest(g.day::date, p_from) as period_from,
             least((g.day + interval '1 month' - interval '1 day')::date, p_to) as period_to
        from generate_series(date_trunc('month', p_from), p_to::timestamp, interval '1 month') as g(day)
    ),
    sides as (
      select s::text as direction from unnest(enum_range(null::contracts.direction)) as s
    )
    select null::date, null::date, null::date, 'contracts'::text, m.direction, m.state::text, count(*)::integer
      from mine m
     group by m.direction, m.state
    union all
    select null::date, null::date, null::date, 'contacts'::text, m.direction, m.state::text,
           count(distinct m.contact_id)::integer
      from mine m
     group by m.direction, m.state
    union all
    select mo.month, mo.period_from, mo.period_to, 'contacts_in_force'::text, s.direction, null::text,
           count(distinct sp.contact_id)::integer
      from months mo
      cross join sides s
      left join mine sp
        on sp.direction = s.direction
       and sp.term && daterange(mo.period_from, mo.period_to, '[]')
     group by mo.month, mo.period_from, mo.period_to, s.direction
     order by 1 nulls first, 4, 5, 6;
end;
$$;

comment on function contracts.counts_by_month(uuid, date, date) is
  'The contracts of a company counted, in the row shape of financial_analysis_by_month() with direction and state beside it. With no month, as the module holds them today: aggregate contracts, how many contracts of each side are in each state; aggregate contacts, how many distinct parties they name (on the sale side, the customers by contract state). For every calendar month from the month of p_from to the month of p_to: aggregate contacts_in_force, per side, how many distinct parties have a contract in force on a day of the month, 0 where none — in force from starts_on, or signed_on where there is no start, to ends_on; running (signed, active) with no end or renewed tacitly, it runs on; never in force when still being agreed, cancelled, over with no end, or with neither a start nor a signature. Every contract is counted, none cut. Needs contracts.read.';

revoke execute on function contracts.in_force_span(contracts.contracts) from public, anon;
revoke execute on function contracts.counts_by_month(uuid, date, date) from public, anon;
grant execute on function contracts.in_force_span(contracts.contracts) to authenticated, service_role;
grant execute on function contracts.counts_by_month(uuid, date, date) to authenticated, service_role;
