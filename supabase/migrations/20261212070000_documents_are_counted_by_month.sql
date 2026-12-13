-- Ekwo OS — the documents of a company counted month by month, and the
-- customers it invoiced in each month, in one read.
--
-- A steering screen says how many invoices are overdue, how many quotes were
-- accepted, how many customers the company invoiced this month. Asked
-- through the list of documents, that is every document of both sides
-- downloaded and counted in a browser, with a rule of its own for what is
-- overdue — and the MCP server, which has no browser, could not answer it at
-- all. `document_counts_by_month()` counts in the database, so the screen
-- and an agent read the same figure from the same function.
--
-- **The row of an analysis.** One row per month of the range and per thing
-- counted, in the shape of `financial_analysis_by_month()`: `month`, the
-- first day of the calendar month; `period_from` and `period_to`, the days
-- it was read over — the first month from `p_from`, the last to `p_to`,
-- every other one whole; then `aggregate`, what is counted, and `amount`,
-- how many. A chart that traces an aggregate by month traces this one.
--
-- **Two aggregates.**
--
-- - `documents`: the documents dated in the month (`document_date`), one row
--   per `doc_type` and `status`, a pair with none having no row.
-- - `customers`: the distinct contacts of the sale invoices posted in the
--   month, one row for every month of the range — 0 where there is none — so
--   that every month has a point. A credit note, a quote or a draft makes
--   nobody a customer. These are the active customers of a company whose
--   contracts module is off; where it is on, the module answers them.
--
-- **The status is the one the data already holds, never a second rule.**
--
-- - A quote or an order: `quote_status()`, the one source every reader asks
--   — sent, accepted, declined, expired, cancelled.
-- - Any other document not posted: its `state`, `cancelled`.
-- - A posted invoice still owed past its due date: `overdue`, by the rule of
--   `owed_on_documents()` word for word — an invoice (a credit note is never
--   overdue), `payment_state` `not_paid` or `partially_paid`, and the day it
--   was to be paid by, its `due_date` or its own date when it names none,
--   before today.
-- - Every other posted document: its `payment_state` as stored —
--   `not_paid`, `partially_paid`, `paid`, `overpaid`, `reversed`.
--
-- The statuses of a type split its documents: no document is counted twice,
-- so `not_paid` is what is owed and not yet due. Counted over every month,
-- `overdue` is the `invoices` of `owed_on_documents()` that are past due on
-- today, and `overdue`, `not_paid` and `partially_paid` together are its
-- `invoices`. Statuses are read today, as `quote_status()` and the list of
-- documents read them: an invoice of March paid in May says `paid` in March.
--
-- **Drafts are left out.** A document whose status is `draft` — an invoice
-- or a credit note not yet posted, a quote or an order not yet sent — is in
-- no row: it is not in the books yet, as `owed_on_documents()` and the
-- reporting views leave it out.
--
-- **Read as the caller.** `security invoker`, through the policies of
-- `documents`, and refused by name to whoever does not hold
-- `documents.read`, as `owed_on_documents()` is.
--
-- Additive: one function and its grants. No table, no column, no index.

create function ekwo.document_counts_by_month(
  p_company_id uuid,
  p_from       date,
  p_to         date
)
returns table (
  month       date,
  period_from date,
  period_to   date,
  aggregate   text,
  doc_type    text,
  status      text,
  amount      integer
)
language plpgsql
stable
security invoker
set search_path = ekwo, pg_temp
as $$
#variable_conflict use_column
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'invalid_period: documents are counted over a period from its first day to its last, and % to % is not one',
      coalesce(p_from::text, 'nothing'), coalesce(p_to::text, 'nothing')
      using errcode = '22023';
  end if;

  if not exists (select 1 from companies c where c.id = p_company_id) then
    raise exception 'unknown_company: %', p_company_id;
  end if;

  if not is_installer() and not coalesce(has_capability(p_company_id, 'documents.read'), false) then
    raise exception 'not_allowed: counting the documents of this company needs documents.read'
      using errcode = '42501';
  end if;

  return query
    with months as (
      -- Every calendar month the range touches, as financial_analysis_by_month() reads them.
      select g.day::date as month,
             greatest(g.day::date, p_from) as period_from,
             least((g.day + interval '1 month' - interval '1 day')::date, p_to) as period_to
        from generate_series(date_trunc('month', p_from), p_to::timestamp, interval '1 month') as g(day)
    ),
    counted as (
      select date_trunc('month', d.document_date)::date as month,
             d.doc_type::text as doc_type,
             d.state,
             d.contact_id,
             case
               when d.doc_type in ('sale_quote', 'purchase_order') then quote_status(d)
               when d.state <> 'posted' then d.state::text
               when d.doc_type in ('sale_invoice', 'purchase_invoice')
                    and d.payment_state in ('not_paid', 'partially_paid')
                    and coalesce(d.due_date, d.document_date) < current_date then 'overdue'
               else d.payment_state::text
             end as status
        from documents d
       where d.company_id = p_company_id
         and d.document_date between p_from and p_to
    )
    select m.month, m.period_from, m.period_to, 'documents'::text, c.doc_type, c.status, count(*)::integer
      from months m
      join counted c on c.month = m.month
     where c.status <> 'draft'
     group by m.month, m.period_from, m.period_to, c.doc_type, c.status
    union all
    select m.month, m.period_from, m.period_to, 'customers'::text, 'sale_invoice'::text, null::text,
           count(distinct c.contact_id)::integer
      from months m
      left join counted c
        on c.month = m.month and c.doc_type = 'sale_invoice' and c.state = 'posted'
     group by m.month, m.period_from, m.period_to
     order by 1, 4, 5, 6;
end;
$$;

comment on function ekwo.document_counts_by_month(uuid, date, date) is
  'The documents of a company counted for every calendar month from the month of p_from to the month of p_to, in the row shape of financial_analysis_by_month(): month (its first day), period_from and period_to (the days read), aggregate, amount. aggregate documents: the documents dated in the month, one row per doc_type and status — quote_status() for a quote or an order, cancelled for a document cancelled, overdue for a posted invoice owed past its due date by the rule of owed_on_documents(), the payment_state otherwise — read today; drafts (status draft) are left out. aggregate customers: the distinct contacts of the sale invoices posted in the month, one row every month, 0 where there is none. Invoker: the caller''s documents.read, refused by name without it.';

revoke execute on function ekwo.document_counts_by_month(uuid, date, date) from public, anon;
grant execute on function ekwo.document_counts_by_month(uuid, date, date) to authenticated, service_role;
