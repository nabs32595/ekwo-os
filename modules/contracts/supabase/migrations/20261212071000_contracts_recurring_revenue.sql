-- Ekwo — the `contracts` module: the recurring revenue of the contracts in
-- force.
--
-- A steering screen says what a company's contracts bring in a year — its
-- annual recurring revenue — and what they brought a year ago. The module
-- holds the figure already, in the schedules of its contracts: each says how
-- many units at what price, how often. Read nowhere, it was worked out by
-- hand or not at all, and an agent could not ask it.
-- `contracts.recurring_revenue()` reads it, as the caller.
--
-- **A projection of the contracts, not revenue in the books.** The figure is
-- what the schedules say the sale contracts in force invoice over twelve
-- months, before tax, as a schedule holds its price. What was invoiced,
-- posted or paid is the ledger's to say; nothing here reads it.
--
-- **The figure at a day** (`p_on`, today where none is given) is the sum,
-- over the schedules of the **sale** contracts in force on that day, of
-- `quantity × unit_price` brought to twelve months by the frequency:
--
-- - **in force** is `contracts.in_force_span()`, the one definition the
--   parties under contract are counted by too: from the start, or the
--   signature, to the end; running with no end or renewed tacitly, it runs
--   on; still being agreed, cancelled, over with no end, or with neither a
--   start nor a signature, never;
-- - **twelve months** are 52 weeks, 12 months, 4 quarters or 1 year;
-- - **a schedule counts from its first period** — the first one it issued,
--   or its `next_on` where it issued none — **to the end of the period that
--   starts on its `until`**, so that a schedule added or stopped inside the
--   term of its contract counts only while it invoices;
-- - **a schedule that issues once** — its `until` before its second period
--   would start — is a one-off, not a recurring revenue, and is left out.
--   The frequencies have no value of their own for a one-off;
-- - **an amendment that changes a quantity or a price from a date**:
--   `contracts.amend()` writes the new figure on the schedule as it is
--   recorded, and the amendment keeps the new figure, not the one it
--   replaced. A figure no amendment changes after the day is the schedule's
--   own. One that an amendment changes after the day is the one the latest
--   amendment effective on or before the day wrote; where none did, the one
--   the schedule invoiced for its latest period started by the day (the
--   product line of that issue, read under the policies of the documents —
--   a heading or a note added to the draft is not it); where it
--   invoiced none, the schedule's own. Any other field an amendment changes —
--   the dates of the contract, a frequency — is read as it stands;
-- - **per currency, never converted.** A contract invoices in its currency
--   and the module holds no rate: each currency is answered on rows of its
--   own, rounded at its decimals by `ekwo.round_amount()`. The company's
--   currency always has its rows, 0 where nothing counts.
--
-- **The rows**, in the shape of `financial_analysis_by_month()` — `month`,
-- `period_from`, `period_to`, `aggregate`, `amount` — with `currency_code`
-- beside it. Two aggregates on every row's day: `annual_recurring_revenue`
-- and `monthly_recurring_revenue`, its twelfth, rounded on its own:
--
-- - with no month, the figure at `p_on` (`period_from` and `period_to` the
--   day);
-- - for the month of `p_on` and each of the twelve before it, the figure at
--   its last day — at `p_on` for the month of `p_on` — so that a chart
--   traces the year and the change over twelve months is read from the
--   first row to the last.
--
-- `contracts.require()` answers first, by name: the module off for the
-- company, or the caller without `contracts.read`. The function is
-- `security invoker`; the policies decide every row.
--
-- Additive: one function and its grants. No table, no column, no index.

create function contracts.recurring_revenue(
  p_company_id uuid,
  p_on         date default null
)
returns table (
  month         date,
  period_from   date,
  period_to     date,
  aggregate     text,
  currency_code text,
  amount        numeric
)
language plpgsql
stable
set search_path = contracts, ekwo, pg_temp
as $$
#variable_conflict use_column
declare
  v_on date := coalesce(p_on, current_date);
begin
  perform contracts.require(p_company_id, 'contracts.read', 'reading the recurring revenue of the contracts');

  return query
    with days as (
      -- The day asked, then the last day of each of the thirteen months.
      select null::date as month, v_on as period_from, v_on as read_on
      union all
      select g.day::date, g.day::date, least((g.day + interval '1 month' - interval '1 day')::date, v_on)
        from generate_series(date_trunc('month', v_on) - interval '12 months', date_trunc('month', v_on),
                             interval '1 month') as g(day)
    ),
    schedules as (
      select c.id as contract_id, c.currency_code::text as currency_code, contracts.in_force_span(c) as term,
             s.id as schedule_id, s.frequency, s.quantity, s.unit_price, s.until,
             coalesce((select min(i.period_start) from contracts.issues i
                        where i.schedule_id = s.id and i.company_id = s.company_id), s.next_on) as first_on
        from contracts.contracts c
        join contracts.schedules s on s.contract_id = c.id and s.company_id = c.company_id
       where c.company_id = p_company_id
         and c.direction = 'sale'
    ),
    recurring as (
      -- A one-off — no second period may start — is left out.
      select r.* from schedules r
       where r.term is not null
         and (r.until is null or r.until >= contracts.step(r.first_on, r.frequency, 1))
    ),
    counted as (
      select d.month, d.period_from, d.read_on, r.currency_code,
             case when am.quantity_later then coalesce(am.quantity_then, issued.quantity, r.quantity)
                  else r.quantity end
             * case when am.price_later then coalesce(am.price_then, issued.unit_price, r.unit_price)
                    else r.unit_price end
             * case r.frequency when 'weekly' then 52 when 'monthly' then 12 when 'quarterly' then 4 else 1 end
               as yearly
        from days d
        join recurring r
          on r.term @> d.read_on
         and r.first_on <= d.read_on
         and (r.until is null or d.read_on < contracts.step(r.until, r.frequency, 1))
        left join lateral (
          select (array_agg(x.f ->> 'quantity' order by a.effective_on desc, a.number desc)
                    filter (where x.f ? 'quantity' and a.effective_on <= d.read_on))[1]::numeric as quantity_then,
                 (array_agg(x.f ->> 'unit_price' order by a.effective_on desc, a.number desc)
                    filter (where x.f ? 'unit_price' and a.effective_on <= d.read_on))[1]::numeric as price_then,
                 coalesce(bool_or(x.f ? 'quantity' and a.effective_on > d.read_on), false) as quantity_later,
                 coalesce(bool_or(x.f ? 'unit_price' and a.effective_on > d.read_on), false) as price_later
            from contracts.amendments a
            cross join lateral (select a.changes -> 'schedules' -> r.schedule_id::text as f) x
           where a.contract_id = r.contract_id and a.company_id = p_company_id
             and a.kind = 'amendment' and jsonb_typeof(x.f) = 'object'
        ) am on true
        left join lateral (
          -- The product line issue_due() wrote: a heading or a note its
          -- reader added to the draft carries no quantity or price of it.
          select l.quantity, l.unit_price
            from contracts.issues i
            join ekwo.document_lines l on l.document_id = i.document_id and l.company_id = i.company_id
           where i.schedule_id = r.schedule_id and i.company_id = p_company_id and i.period_start <= d.read_on
             and l.line_type = 'product'
           order by i.period_start desc, l.sequence
           limit 1
        ) issued on am.quantity_later or am.price_later
    ),
    currencies as (
      select co.currency_code::text as currency_code from ekwo.companies co where co.id = p_company_id
      union
      select ct.currency_code from counted ct
    ),
    summed as (
      select d.month, d.period_from, d.read_on, cu.currency_code,
             coalesce(sum(ct.yearly), 0) as yearly,
             ekwo.rounding_of(p_company_id, cu.currency_code) as rounding
        from days d
        cross join currencies cu
        left join counted ct
          on ct.read_on = d.read_on and ct.currency_code = cu.currency_code
         and ct.month is not distinct from d.month
       group by d.month, d.period_from, d.read_on, cu.currency_code
    )
    select s.month, s.period_from, s.read_on, 'annual_recurring_revenue'::text, s.currency_code,
           ekwo.round_amount(s.yearly, s.rounding)
      from summed s
    union all
    select s.month, s.period_from, s.read_on, 'monthly_recurring_revenue'::text, s.currency_code,
           ekwo.round_amount(s.yearly / 12, s.rounding)
      from summed s
     order by 1 nulls first, 4, 5;
end;
$$;

comment on function contracts.recurring_revenue(uuid, date) is
  'The recurring revenue of the sale contracts of a company, a projection of their schedules and not revenue in the books, before tax. On a day (p_on, today when null): the sum over the schedules of the sale contracts in force that day — contracts.in_force_span() — of quantity × unit_price brought to twelve months (52 weeks, 12 months, 4 quarters, 1 year); a schedule counts from its first period to the end of the period that starts on its until, and one that issues once is left out. A quantity or a price an amendment changes after the day is read as the latest amendment effective by the day wrote it, else as the schedule invoiced it for its latest period started by the day, else as it stands. Per currency, never converted, rounded at its decimals; the company''s currency always answered, 0 where nothing counts. Rows in the shape of financial_analysis_by_month() with currency_code: aggregates annual_recurring_revenue and monthly_recurring_revenue (its twelfth), with no month at p_on, and for the month of p_on and the twelve before it at the last day of the month (p_on for its own). Needs contracts.read.';

revoke execute on function contracts.recurring_revenue(uuid, date) from public, anon;
grant execute on function contracts.recurring_revenue(uuid, date) to authenticated, service_role;
