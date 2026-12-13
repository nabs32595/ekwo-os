import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, freshDatabase, one, rows } from './helpers/db.js';
import { newCompany, newContact, newDocument, newUser } from './helpers/factory.js';
import type { Pack } from '../packages/cli/src/index.js';
import { allPacks } from './helpers/packs.js';

/**
 * The readings an overview makes without downloading the books.
 *
 * `owed_on_documents(company, on)` is what the invoices of a company are
 * still owed, per side and currency. It is held here to the rule a client
 * applies to the list of documents — the rows of `documents` a person may
 * read, kept when they are an invoice, posted, and in a payment state still
 * owed (`not_paid`, `partially_paid`), what is left of each added up, and
 * what of it was due before the day — over books that hold every kind of
 * document that rule leaves out: a draft, a draft with no contact, a credit
 * note, a quote, an invoice paid in full, one paid in part, one cancelled,
 * and an invoice in a second currency.
 *
 * `financial_analysis_by_month(company, from, to)` is `financial_analysis()`
 * once per month of the range. It is held to twelve calls of that function
 * over the same dates, row for row.
 *
 * `document_counts_by_month(company, from, to)` counts the documents of each
 * month by type and status, and the customers invoiced in it. It is held to
 * the same rows counted by a client out of the list of documents, and what it
 * calls overdue to what `owed_on_documents()` calls owed and overdue.
 *
 * All three read as the caller, and are refused by name to a person without the
 * capability their reading needs.
 */

interface Line {
  tax: string;
  account: string;
}

/** The first line of a golden document of this type that names a tax and an account. */
function lineOf(pack: Pack, type: string): Line | null {
  for (const document of pack.golden?.documents ?? []) {
    if (document.type !== type) continue;
    for (const line of document.lines) {
      if (line.tax && line.account) return { tax: line.tax, account: line.account };
    }
  }
  return null;
}

/** A pack whose golden books a sale and a purchase and that carries an analysis. */
const pack = allPacks.find(
  (p) => p.analysis !== null && lineOf(p, 'sale_invoice') !== null && lineOf(p, 'purchase_invoice') !== null,
)!;

const ON = '2026-09-14';

let db: PGlite;
let companyId: string;
let ownerId: string;
let readerId: string;

type DocType = 'sale_invoice' | 'sale_credit_note' | 'sale_quote' | 'purchase_invoice' | 'purchase_credit_note' | 'purchase_order';

async function draft(type: DocType, contactId: string, date: string, dueDate: string | null): Promise<string> {
  const line = lineOf(pack, type.startsWith('sale') ? 'sale_invoice' : 'purchase_invoice')!;
  return newDocument(db, companyId, {
    docType: type,
    contactId,
    date,
    dueDate,
    lines: [{ unitPrice: 1_000, taxCode: line.tax, accountCode: line.account }],
  });
}

async function posted(type: DocType, contactId: string, date: string, dueDate: string | null): Promise<string> {
  const id = await draft(type, contactId, date, dueDate);
  await db.query(`select post_document($1)`, [id]);
  return id;
}

/** A payment of part of a posted invoice, matched against it. */
async function pay(documentId: string, share: number): Promise<void> {
  const payment = await one<{ id: string }>(
    db,
    `insert into payments (company_id, direction, payment_date, amount, contact_id, journal_id)
     select d.company_id,
            case when d.doc_type = 'sale_invoice' then 'inbound' else 'outbound' end::payment_direction,
            d.document_date, round(d.amount_total * $2, 2), d.contact_id,
            (select j.id from journals j where j.company_id = d.company_id and j.journal_type = 'bank' order by j.code limit 1)
       from documents d where d.id = $1
     returning id`,
    [documentId, share],
  );
  await db.query(`select post_payment($1)`, [payment.id]);
  await db.query(
    `select reconcile(
       (select l.id from entry_lines l join documents d on d.entry_id = l.entry_id
          join accounts a on a.id = l.account_id
         where d.id = $1 and a.reconcilable),
       (select l.id from entry_lines l join payments p on p.entry_id = l.entry_id
          join accounts a on a.id = l.account_id
         where p.id = $2 and a.reconcilable))`,
    [documentId, payment.id],
  );
}

interface Owed {
  side: string;
  currency_code: string;
  invoices: number;
  owed: string;
  overdue: string;
}

async function owedAs(userId: string, on = ON): Promise<Owed[]> {
  return asUser(db, userId, () =>
    rows<Owed>(
      db,
      `select side, currency_code, invoices, owed::text, overdue::text from owed_on_documents($1, $2::date)`,
      [companyId, on],
    ),
  );
}

/**
 * The rule a client applies to the list of documents, written as it is
 * written there: from the rows the person may read, a draft with no contact
 * left out, the invoices posted and still owed, what is left of each added in
 * cents, and what of it was due before the day.
 */
async function owedAsTheListSaysIt(userId: string, on = ON): Promise<Owed[]> {
  const listed = await asUser(db, userId, () =>
    rows<{
      doc_type: string;
      state: string;
      payment_state: string;
      contact_id: string | null;
      document_date: string;
      due_date: string | null;
      currency_code: string;
      amount_residual: string;
    }>(
      db,
      `select doc_type::text, state::text, payment_state::text, contact_id, document_date::text,
              due_date::text, currency_code::text, amount_residual::text
         from documents where company_id = $1`,
      [companyId],
    ),
  );
  const stillOwed = new Set(['not_paid', 'partially_paid']);
  const kept = listed.filter(
    (d) =>
      !(d.state === 'draft' && d.contact_id === null) &&
      d.doc_type.slice(d.doc_type.indexOf('_') + 1) === 'invoice' &&
      d.state === 'posted' &&
      stillOwed.has(d.payment_state),
  );
  const groups = new Map<string, { side: string; currency: string; count: number; cents: number; lateCents: number }>();
  for (const d of kept) {
    const side = d.doc_type.startsWith('sale') ? 'sale' : 'purchase';
    const key = `${side}/${d.currency_code}`;
    const group = groups.get(key) ?? { side, currency: d.currency_code, count: 0, cents: 0, lateCents: 0 };
    const cents = Math.round(Number(d.amount_residual) * 100);
    group.count += 1;
    group.cents += cents;
    if ((d.due_date ?? d.document_date) < on) group.lateCents += cents;
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => b.side.localeCompare(a.side) || a.currency.localeCompare(b.currency))
    .map((g) => ({
      side: g.side,
      currency_code: g.currency,
      invoices: g.count,
      owed: (g.cents / 100).toFixed(2),
      overdue: (g.lateCents / 100).toFixed(2),
    }));
}

const asNumbers = (found: Owed[]): unknown[] =>
  found.map((row) => ({ ...row, owed: Number(row.owed), overdue: Number(row.overdue) }));

beforeAll(async () => {
  db = await freshDatabase();
  readerId = await newUser(db);
  // country-literal: a pack picked by what its golden books.
  const company = await newCompany(db, { country: pack.manifest.country, chart: pack.golden?.chart ?? null });
  companyId = company.companyId;
  ownerId = company.ownerId;
  await db.query(`insert into company_members (company_id, user_id, role) values ($1, $2, 'accountant')`, [
    companyId,
    readerId,
  ]);

  const country = pack.manifest.country;
  const customer = await newContact(db, companyId, { name: 'Customer', country });
  const supplier = await newContact(db, companyId, { name: 'Supplier', type: 'supplier', country });

  // Still owed: two invoices past their date — one paid in part — one not yet
  // due, one with no due date read on its own date, and a purchase.
  const paidInPart = await posted('sale_invoice', customer, '2026-05-02', '2026-06-01');
  await pay(paidInPart, 0.4);
  await posted('sale_invoice', customer, '2026-08-01', '2026-09-13');
  await posted('sale_invoice', customer, '2026-09-01', '2026-09-14');
  await posted('sale_invoice', customer, '2026-09-10', null);
  await posted('purchase_invoice', supplier, '2026-07-01', '2026-08-21');
  await posted('purchase_invoice', supplier, '2026-09-12', '2026-10-12');

  // Owed, but in a second currency: its own row, never added.
  const foreign = await one<{ code: string }>(
    db,
    `select c.code::text as code from currencies c
      where c.code <> (select currency_code from companies where id = $1) and c.decimal_places = 2
      order by c.code limit 1`,
    [companyId],
  );
  const abroad = await draft('sale_invoice', customer, '2026-06-10', '2026-07-10');
  await db.query(`update documents set currency_code = $2, exchange_rate = 2 where id = $1`, [abroad, foreign.code]);
  await db.query(`select post_document($1)`, [abroad]);

  // Not owed, each for its own reason.
  await pay(await posted('sale_invoice', customer, '2026-04-01', '2026-05-01'), 1);
  await posted('sale_credit_note', customer, '2026-05-15', '2026-06-15');
  await posted('purchase_credit_note', supplier, '2026-05-15', '2026-06-15');
  await draft('sale_invoice', customer, '2026-03-01', '2026-04-01');
  await draft('sale_quote', customer, '2026-03-01', '2026-04-01');
  await draft('purchase_order', supplier, '2026-03-01', '2026-04-01');
  const cancelled = await posted('sale_invoice', customer, '2026-03-05', '2026-04-05');
  await asUser(db, ownerId, () => db.query(`select cancel_document($1)`, [cancelled]));
  // A draft sent from the phone: no contact yet.
  await db.query(
    `insert into documents (company_id, doc_type, contact_id, document_date) values ($1, 'purchase_invoice', null, '2026-03-01')`,
    [companyId],
  );
}, 300_000);

afterAll(async () => {
  await db?.close();
});

describe('owed_on_documents()', () => {
  it('says what the list of documents adds up, side by side and currency by currency', async () => {
    const found = await owedAs(readerId);
    expect(asNumbers(found)).toEqual(asNumbers(await owedAsTheListSaysIt(readerId)));
    // The books hold both sides, and the sale in two currencies.
    expect(found.map((row) => row.side)).toEqual(['sale', 'sale', 'purchase']);
    expect(new Set(found.filter((row) => row.side === 'sale').map((row) => row.currency_code)).size).toBe(2);
  });

  it('counts an invoice due on the day as not yet overdue, and one due the day before as overdue', async () => {
    const before = await owedAs(readerId, '2026-09-14');
    const after = await owedAs(readerId, '2026-09-15');
    expect(asNumbers(after)).toEqual(asNumbers(await owedAsTheListSaysIt(readerId, '2026-09-15')));
    const sale = (found: Owed[]): Owed =>
      found.find(
        (row) => row.side === 'sale' && row.invoices === Math.max(...found.filter((r) => r.side === 'sale').map((r) => r.invoices)),
      )!;
    expect(Number(sale(after).overdue)).toBeGreaterThan(Number(sale(before).overdue));
    expect(sale(after).owed).toBe(sale(before).owed);
  });

  it('is refused by name without documents.read', async () => {
    await db.query(
      `update company_members set capabilities_revoked = array['documents.read'] where company_id = $1 and user_id = $2`,
      [companyId, readerId],
    );
    try {
      await expect(owedAs(readerId)).rejects.toThrow(/not_allowed: .*documents\.read/);
    } finally {
      await db.query(`update company_members set capabilities_revoked = '{}' where company_id = $1 and user_id = $2`, [
        companyId,
        readerId,
      ]);
    }
  });

  it('refuses a missing day by name', async () => {
    await expect(owedAs(readerId, null as unknown as string)).rejects.toThrow(/invalid_date/);
  });
});

interface Monthly {
  month: string;
  period_from: string;
  period_to: string;
  aggregate: string;
  amount: string;
  accounts: unknown;
  source: string;
}

/** The twelve months that end on a day, each read whole except the last, read to that day. */
function twelveMonthsTo(to: string): { month: string; from: string; to: string }[] {
  const [year, month] = to.split('-').map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, index) => {
    const first = new Date(Date.UTC(year, month - 12 + index, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
    const day = (d: Date): string => d.toISOString().slice(0, 10);
    return { month: day(first), from: day(first), to: day(last) < to ? day(last) : to };
  });
}

describe('financial_analysis_by_month()', () => {
  it('gives, month by month, the rows of financial_analysis() over the same dates', async () => {
    const months = twelveMonthsTo(ON);
    const found = await asUser(db, readerId, () =>
      rows<Monthly>(
        db,
        `select month::text, period_from::text, period_to::text, aggregate, amount::text, accounts, source
           from financial_analysis_by_month($1, $2::date, $3::date)`,
        [companyId, months[0]!.from, ON],
      ),
    );
    const expected: Monthly[] = [];
    for (const month of months) {
      const once = await asUser(db, readerId, () =>
        rows<Omit<Monthly, 'month' | 'period_from' | 'period_to'>>(
          db,
          `select aggregate, amount::text, accounts, source from financial_analysis($1, $2::date, $3::date)`,
          [companyId, month.from, month.to],
        ),
      );
      expected.push(...once.map((row) => ({ month: month.month, period_from: month.from, period_to: month.to, ...row })));
    }
    expect(expected.length).toBeGreaterThan(0);
    expect(found).toEqual(expected);
    // The months that hold the books read something.
    expect(found.some((row) => row.aggregate === 'revenue' && Number(row.amount) !== 0)).toBe(true);
  });

  it('reads a range inside one month from its first day to its last', async () => {
    const found = await asUser(db, readerId, () =>
      rows<{ month: string; period_from: string; period_to: string }>(
        db,
        `select distinct month::text, period_from::text, period_to::text
           from financial_analysis_by_month($1, '2026-09-03'::date, '2026-09-10'::date)`,
        [companyId],
      ),
    );
    expect(found).toEqual([{ month: '2026-09-01', period_from: '2026-09-03', period_to: '2026-09-10' }]);
  });

  it('is refused by name without entries.read, and on a period that is not one', async () => {
    await db.query(
      `update company_members set capabilities_revoked = array['entries.read'] where company_id = $1 and user_id = $2`,
      [companyId, readerId],
    );
    try {
      await expect(
        asUser(db, readerId, () => db.query(`select * from financial_analysis_by_month($1, '2026-01-01', '2026-09-14')`, [companyId])),
      ).rejects.toThrow(/not_allowed: .*entries\.read/);
    } finally {
      await db.query(`update company_members set capabilities_revoked = '{}' where company_id = $1 and user_id = $2`, [
        companyId,
        readerId,
      ]);
    }
    await expect(
      asUser(db, readerId, () => db.query(`select * from financial_analysis_by_month($1, '2026-09-14', '2026-01-01')`, [companyId])),
    ).rejects.toThrow(/invalid_period/);
  });
});

interface Counted {
  month: string;
  period_from: string;
  period_to: string;
  aggregate: string;
  doc_type: string;
  status: string | null;
  amount: number;
}

async function countsAs(userId: string, from: string, to: string, company = companyId): Promise<Counted[]> {
  return asUser(db, userId, () =>
    rows<Counted>(
      db,
      `select month::text, period_from::text, period_to::text, aggregate, doc_type, status, amount
         from document_counts_by_month($1, $2::date, $3::date)`,
      [company, from, to],
    ),
  );
}

/**
 * The same counts, worked out of the rows of `documents` the person may read,
 * with the rule a client would write: the status of a quote or an order is
 * `quote_status()`, a document not posted its state, a posted invoice still
 * owed past its due date overdue — what `owed_on_documents()` calls overdue,
 * on today — and any other posted document its payment state; a draft is
 * counted nowhere. The customers of a month are the contacts of its posted
 * sale invoices, each once.
 */
async function countsAsTheListSaysIt(userId: string, from: string, to: string): Promise<Counted[]> {
  const listed = await asUser(db, userId, () =>
    rows<{
      doc_type: string;
      state: string;
      payment_state: string;
      quote_status: string | null;
      contact_id: string | null;
      document_date: string;
      due_date: string | null;
      today: string;
    }>(
      db,
      `select d.doc_type::text, d.state::text, d.payment_state::text, quote_status(d) as quote_status, d.contact_id,
              d.document_date::text, d.due_date::text, current_date::text as today
         from documents d where d.company_id = $1`,
      [companyId],
    ),
  );
  const statusOf = (d: (typeof listed)[number]): string => {
    if (d.quote_status !== null) return d.quote_status;
    if (d.state !== 'posted') return d.state;
    const owed = d.doc_type.endsWith('_invoice') && ['not_paid', 'partially_paid'].includes(d.payment_state);
    return owed && (d.due_date ?? d.document_date) < d.today ? 'overdue' : d.payment_state;
  };
  const found: Counted[] = [];
  for (let first = `${from.slice(0, 7)}-01`; first <= to; ) {
    const next = new Date(`${first}T00:00:00Z`);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const last = new Date(next.getTime() - 86_400_000).toISOString().slice(0, 10);
    const month = { month: first, period_from: first < from ? from : first, period_to: last > to ? to : last };
    const inMonth = listed.filter((d) => d.document_date >= month.period_from && d.document_date <= month.period_to);
    const pairs = new Map<string, number>();
    for (const d of inMonth) {
      const status = statusOf(d);
      if (status === 'draft') continue;
      const key = `${d.doc_type}\u0000${status}`;
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
    const customers = new Set(
      inMonth.filter((d) => d.doc_type === 'sale_invoice' && d.state === 'posted').map((d) => d.contact_id),
    );
    found.push({ ...month, aggregate: 'customers', doc_type: 'sale_invoice', status: null, amount: customers.size });
    for (const [key, amount] of [...pairs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const [docType, status] = key.split('\u0000') as [string, string];
      found.push({ ...month, aggregate: 'documents', doc_type: docType, status, amount });
    }
    first = next.toISOString().slice(0, 10);
  }
  return found;
}

describe('document_counts_by_month()', () => {
  beforeAll(async () => {
    // A quote sent and one accepted, and a second customer invoiced in a
    // month the first one is invoiced in too.
    const country = pack.manifest.country;
    const customer = await one<{ id: string }>(db, `select id from contacts where company_id = $1 and name = 'Customer'`, [
      companyId,
    ]);
    const sent = await draft('sale_quote', customer.id, '2026-08-05', '2099-12-31');
    await db.query(`update documents set sent_at = now() where id = $1`, [sent]);
    const accepted = await draft('sale_quote', customer.id, '2026-08-06', '2099-12-31');
    await db.query(`update documents set sent_at = now(), accepted_at = now() where id = $1`, [accepted]);
    const other = await newContact(db, companyId, { name: 'Other customer', country });
    await posted('sale_invoice', other, '2026-09-11', '2099-12-31');
  });

  it('counts what the list of documents says, month by month, drafts left out', async () => {
    const found = await countsAs(readerId, '2026-01-01', ON);
    expect(found).toEqual(await countsAsTheListSaysIt(readerId, '2026-01-01', ON));
    expect(found.some((row) => row.status === 'draft')).toBe(false);
    // The books hold every kind of status the rule gives.
    const statuses = new Set(found.filter((row) => row.aggregate === 'documents').map((row) => row.status));
    for (const status of ['overdue', 'not_paid', 'paid', 'cancelled', 'sent', 'accepted']) expect(statuses).toContain(status);
    // September has two customers invoiced, each counted once.
    expect(found.find((row) => row.month === '2026-09-01' && row.aggregate === 'customers')?.amount).toBe(2);
  });

  it('gives what is overdue as owed_on_documents() counts it', async () => {
    const today = (await one<{ today: string }>(db, `select current_date::text as today`)).today;
    const owed = await owedAs(readerId, today);
    const found = await countsAs(readerId, '2000-01-01', today);
    const ofSide = (side: string, statuses: string[]): number =>
      found
        .filter((row) => row.aggregate === 'documents' && row.doc_type === `${side}_invoice` && statuses.includes(row.status!))
        .reduce((sum, row) => sum + row.amount, 0);
    for (const side of ['sale', 'purchase']) {
      const invoices = owed.filter((row) => row.side === side).reduce((sum, row) => sum + row.invoices, 0);
      expect(ofSide(side, ['overdue', 'not_paid', 'partially_paid']), side).toBe(invoices);
    }
  });

  it('gives every month a customers row, 0 in a month with no document, and no document row', async () => {
    const found = await countsAs(readerId, '2025-11-15', '2026-02-10');
    expect(found).toEqual([
      { month: '2025-11-01', period_from: '2025-11-15', period_to: '2025-11-30', aggregate: 'customers', doc_type: 'sale_invoice', status: null, amount: 0 },
      { month: '2025-12-01', period_from: '2025-12-01', period_to: '2025-12-31', aggregate: 'customers', doc_type: 'sale_invoice', status: null, amount: 0 },
      { month: '2026-01-01', period_from: '2026-01-01', period_to: '2026-01-31', aggregate: 'customers', doc_type: 'sale_invoice', status: null, amount: 0 },
      { month: '2026-02-01', period_from: '2026-02-01', period_to: '2026-02-10', aggregate: 'customers', doc_type: 'sale_invoice', status: null, amount: 0 },
    ]);
  });

  it('leaves the draft invoices of a month out, and keeps its cancelled one', async () => {
    // March holds a draft sale invoice, a draft from the phone, and one sale
    // invoice posted then cancelled; its quote and its order were never sent,
    // and quote_status() says they expired.
    const march = (await countsAs(readerId, '2026-03-01', '2026-03-31')).filter(
      (row) => row.aggregate === 'documents' && row.doc_type.endsWith('_invoice'),
    );
    expect(march.map((row) => [row.doc_type, row.status, row.amount])).toEqual([['sale_invoice', 'cancelled', 1]]);
    const drafts = await one<{ n: number }>(
      db,
      `select count(*)::integer as n from documents
        where company_id = $1 and state = 'draft' and doc_type::text like '%_invoice'
          and document_date between '2026-03-01' and '2026-03-31'`,
      [companyId],
    );
    expect(drafts.n).toBe(2);
  });

  it('answers an empty company with a customers row of 0 for each month', async () => {
    const empty = await newCompany(db, { country: pack.manifest.country, chart: pack.golden?.chart ?? null });
    const found = await asUser(db, empty.ownerId, () =>
      rows<Counted>(db, `select aggregate, amount from document_counts_by_month($1, '2026-01-01', '2026-03-31')`, [empty.companyId]),
    );
    expect(found).toEqual([
      { aggregate: 'customers', amount: 0 },
      { aggregate: 'customers', amount: 0 },
      { aggregate: 'customers', amount: 0 },
    ]);
  });

  it('is refused by name without documents.read, to a stranger, and on a period that is not one', async () => {
    await db.query(
      `update company_members set capabilities_revoked = array['documents.read'] where company_id = $1 and user_id = $2`,
      [companyId, readerId],
    );
    try {
      await expect(countsAs(readerId, '2026-01-01', ON)).rejects.toThrow(/not_allowed: .*documents\.read/);
    } finally {
      await db.query(`update company_members set capabilities_revoked = '{}' where company_id = $1 and user_id = $2`, [
        companyId,
        readerId,
      ]);
    }
    const stranger = await newUser(db);
    await expect(countsAs(stranger, '2026-01-01', ON)).rejects.toThrow(/not_allowed|unknown_company/);
    await expect(countsAs(readerId, ON, '2026-01-01')).rejects.toThrow(/invalid_period/);
  });
});
