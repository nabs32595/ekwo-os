import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, expectError, freshDatabase, one, rows } from '../../../tests/helpers/db.js';
import { newCompany, newContact, newUser } from '../../../tests/helpers/factory.js';

// `contracts.recurring_revenue()` brings the schedules of the sale contracts
// in force to twelve months. Each contract below is written for one case the
// function documents, and the day read is 15 June 2026, so that the thirteen
// months run from June 2025 to June 2026.

let db: PGlite;
let companyId: string;
let ownerId: string;
let currency: string;
let otherCurrency: string;

interface Read {
  month: string | null;
  period_from: string;
  period_to: string;
  aggregate: string;
  currency_code: string;
  amount: string;
}

async function readAs(userId: string, company: string, on: string | null): Promise<Read[]> {
  return asUser(db, userId, () =>
    rows<Read>(
      db,
      `select month::text, period_from::text, period_to::text, aggregate, currency_code, amount::text
         from contracts.recurring_revenue($1, $2::date)`,
      [company, on],
    ),
  );
}

/** The annual figure of one currency, on the row of a month, or with no month for the day asked. */
const yearly = (found: Read[], month: string | null, code = currency): string | undefined =>
  found.find((row) => row.month === month && row.currency_code === code && row.aggregate === 'annual_recurring_revenue')
    ?.amount;

/** A contract written as it stands, past the trigger's checks of a move: the module's own table. */
async function contract(
  contact: string,
  number: string,
  fields: { direction?: string; state?: string; starts_on: string; ends_on?: string; currency_code?: string },
): Promise<string> {
  return (
    await one<{ id: string }>(
      db,
      `insert into contracts.contracts (company_id, contact_id, number, name, kind, direction, state, starts_on, ends_on,
                                        currency_code)
       values ($1, $2, $3, $3, 'subscription', $4::contracts.direction, $5::contracts.contract_state, $6, $7, $8)
       returning id`,
      [
        companyId,
        contact,
        number,
        fields.direction ?? 'sale',
        fields.state ?? 'active',
        fields.starts_on,
        fields.ends_on ?? null,
        fields.currency_code ?? null,
      ],
    )
  ).id;
}

async function schedule(
  contractId: string,
  fields: { frequency: string; quantity?: string; unit_price: string; next_on: string; until?: string },
): Promise<string> {
  return (
    await one<{ id: string }>(
      db,
      `insert into contracts.schedules (company_id, contract_id, name, quantity, unit_price, frequency, next_on, until)
       values ($1, $2, 'Line', $3, $4, $5::contracts.frequency, $6, $7)
       returning id`,
      [companyId, contractId, fields.quantity ?? '1', fields.unit_price, fields.frequency, fields.next_on, fields.until ?? null],
    )
  ).id;
}

async function amend(contractId: string, scheduleId: string, effectiveOn: string, unitPrice: string): Promise<void> {
  await asUser(db, ownerId, () =>
    db.query(
      `select contracts.amend($1, $2, 'New price', $3::date,
                              jsonb_build_object('schedules', jsonb_build_object($4::text, jsonb_build_object('unit_price', $5::numeric))))`,
      [companyId, contractId, effectiveOn, scheduleId, unitPrice],
    ),
  );
}

beforeAll(async () => {
  db = await freshDatabase();
  ({ companyId, ownerId } = await newCompany(db, { name: 'Recurring Agreements' }));
  await asUser(db, ownerId, () => db.query(`select enable_module($1, 'contracts')`, [companyId]));
  currency = (await one<{ code: string }>(db, `select currency_code as code from companies where id = $1`, [companyId])).code;
  otherCurrency = (
    await one<{ code: string }>(db, `select code from currencies where code <> $1 and active order by code limit 1`, [currency])
  ).code;
  const customer = await newContact(db, companyId, { name: 'Customer' });
  const supplier = await newContact(db, companyId, { name: 'Supplier', type: 'supplier' });

  // Invoiced at 100 a month from January to March, then 150 from 1 May by an
  // amendment: the amendment keeps 150, the issues keep the 100 it replaced.
  const raised = await contract(customer, 'R-AMEND', { starts_on: '2026-01-01' });
  const raisedLine = await schedule(raised, { frequency: 'monthly', unit_price: '100', next_on: '2026-01-01' });
  await asUser(db, ownerId, () => db.query(`select * from contracts.issue_due($1, date '2026-03-31')`, [companyId]));
  await amend(raised, raisedLine, '2026-05-01', '150');

  // Monthly 2 × 100, with a one-off of 5 000 beside it that issues once.
  const monthly = await contract(customer, 'R-MONTH', { starts_on: '2026-01-01' });
  await schedule(monthly, { frequency: 'monthly', quantity: '2', unit_price: '100', next_on: '2026-01-01' });
  await schedule(monthly, { frequency: 'monthly', unit_price: '5000', next_on: '2026-03-01', until: '2026-03-01' });
  // Quarterly 300, yearly 1 000 and weekly 10, on contracts with no end.
  await schedule(await contract(customer, 'R-QUARTER', { starts_on: '2026-01-01' }), {
    frequency: 'quarterly',
    unit_price: '300',
    next_on: '2026-01-01',
  });
  const yearlyContract = await contract(customer, 'R-YEAR', { starts_on: '2026-01-01' });
  await schedule(yearlyContract, { frequency: 'yearly', unit_price: '1000', next_on: '2026-01-01' });
  await schedule(yearlyContract, { frequency: 'weekly', unit_price: '10', next_on: '2026-01-05' });
  // Amended twice without an issue: 110 from February, 120 from July.
  const twice = await contract(customer, 'R-TWICE', { starts_on: '2026-01-01' });
  const twiceLine = await schedule(twice, { frequency: 'monthly', unit_price: '100', next_on: '2026-04-01' });
  await amend(twice, twiceLine, '2026-02-01', '110');
  await amend(twice, twiceLine, '2026-07-01', '120');
  // Ended on 31 March: 50 a month from January 2025 to then.
  await schedule(await contract(customer, 'R-ENDED', { state: 'expired', starts_on: '2025-01-01', ends_on: '2026-03-31' }), {
    frequency: 'monthly',
    unit_price: '50',
    next_on: '2025-01-01',
  });
  // Still being agreed, and bought rather than sold: neither counts.
  await schedule(await contract(customer, 'R-DRAFT', { state: 'draft', starts_on: '2026-01-01' }), {
    frequency: 'monthly',
    unit_price: '999',
    next_on: '2026-01-01',
  });
  await schedule(await contract(supplier, 'P-BUY', { direction: 'purchase', starts_on: '2026-01-01' }), {
    frequency: 'monthly',
    unit_price: '999',
    next_on: '2026-01-01',
  });
  // In another currency: answered on its own rows, never added.
  await schedule(await contract(customer, 'R-OTHER', { starts_on: '2026-01-01', currency_code: otherCurrency }), {
    frequency: 'monthly',
    unit_price: '10',
    next_on: '2026-01-01',
  });
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('contracts.recurring_revenue()', () => {
  it('brings every recurring schedule of the sale contracts in force to twelve months, on the day asked', async () => {
    const found = await readAs(ownerId, companyId, '2026-06-15');
    // 2 × 100 × 12 + 300 × 4 + 1 000 + 10 × 52 + 150 × 12 (amended from May)
    // + 110 × 12 (the July price is not yet in force): 8 240. The one-off,
    // the ended contract, the draft and the purchase are not in it.
    expect(yearly(found, null)).toBe('8240.00');
    expect(found.find((row) => row.month === null && row.currency_code === currency && row.aggregate === 'monthly_recurring_revenue')?.amount).toBe('686.67');
    const day = found.find((row) => row.month === null);
    expect([day?.period_from, day?.period_to]).toEqual(['2026-06-15', '2026-06-15']);
  });

  it('answers the figure at the end of the month of the day and of each of the twelve before it', async () => {
    const found = await readAs(ownerId, companyId, '2026-06-15');
    const months = found.filter((row) => row.month !== null && row.currency_code === currency && row.aggregate === 'annual_recurring_revenue');
    expect(months.map((row) => row.month)).toEqual([
      '2025-06-01', '2025-07-01', '2025-08-01', '2025-09-01', '2025-10-01', '2025-11-01',
      '2025-12-01', '2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01',
    ]);
    expect(months.at(-1)?.period_to).toBe('2026-06-15');
    expect(months.at(0)?.period_to).toBe('2025-06-30');
    // Before the contracts of 2026, only the one that ended: 50 × 12.
    expect(yearly(found, '2025-12-01')).toBe('600.00');
    // At the end of April: the ended contract is out, the amended one still
    // at the 100 it invoiced in March, the other at the 110 of February —
    // and the schedule of R-TWICE, whose first period is in April, counts.
    expect(yearly(found, '2026-04-01')).toBe(String(2400 + 1200 + 1000 + 520 + 1200 + 1320) + '.00');
    // At the end of May, the amendment of 1 May holds: 150 × 12.
    expect(yearly(found, '2026-05-01')).toBe(String(2400 + 1200 + 1000 + 520 + 1800 + 1320) + '.00');
    // At the end of March, R-TWICE has not started yet; the ended contract
    // still runs; the one-off is never counted.
    expect(yearly(found, '2026-03-01')).toBe(String(2400 + 1200 + 1000 + 520 + 1200 + 600) + '.00');
  });

  it('reads an amendment from the day it holds', async () => {
    const july = await readAs(ownerId, companyId, '2026-07-31');
    // R-TWICE at 120 from July: 8 240 − 1 320 + 1 440.
    expect(yearly(july, null)).toBe('8360.00');
  });

  it('reads the product line of the latest issue, not a heading its reader added before it', async () => {
    const own = await newCompany(db, { name: 'Headed Agreements' });
    await asUser(db, own.ownerId, () => db.query(`select enable_module($1, 'contracts')`, [own.companyId]));
    const party = await newContact(db, own.companyId, { name: 'Customer' });
    const agreement = (
      await one<{ id: string }>(
        db,
        `insert into contracts.contracts (company_id, contact_id, number, name, kind, direction, state, starts_on)
         values ($1, $2, 'H-1', 'H-1', 'subscription', 'sale', 'active', '2026-01-01') returning id`,
        [own.companyId, party],
      )
    ).id;
    const line = (
      await one<{ id: string }>(
        db,
        `insert into contracts.schedules (company_id, contract_id, name, quantity, unit_price, frequency, next_on)
         values ($1, $2, 'Line', 1, 100, 'monthly', '2026-01-01') returning id`,
        [own.companyId, agreement],
      )
    ).id;
    await asUser(db, own.ownerId, () => db.query(`select * from contracts.issue_due($1, date '2026-03-31')`, [own.companyId]));
    const march = (
      await one<{ document_id: string }>(
        db,
        `select document_id from contracts.issues where schedule_id = $1 order by period_start desc limit 1`,
        [line],
      )
    ).document_id;
    await asUser(db, own.ownerId, () =>
      db.query(
        `insert into document_lines (document_id, company_id, sequence, line_type, name) values ($1, $2, 5, 'section', 'Heading')`,
        [march, own.companyId],
      ),
    );
    await asUser(db, own.ownerId, () =>
      db.query(
        `select contracts.amend($1, $2, 'New price', date '2026-05-01',
                                jsonb_build_object('schedules', jsonb_build_object($3::text, jsonb_build_object('unit_price', 150))))`,
        [own.companyId, agreement, line],
      ),
    );
    // Before the amendment, the 100 the March issue invoiced: 1 200.
    const code = (await one<{ code: string }>(db, `select currency_code as code from companies where id = $1`, [own.companyId])).code;
    expect(yearly(await readAs(own.ownerId, own.companyId, '2026-04-15'), null, code)).toBe('1200.00');
  });

  it('answers each currency on its own rows, never converted or added', async () => {
    const found = await readAs(ownerId, companyId, '2026-06-15');
    expect(Number(yearly(found, null, otherCurrency))).toBe(120);
    expect(new Set(found.map((row) => row.currency_code))).toEqual(new Set([currency, otherCurrency]));
    // Before the contract in the other currency, its rows are there at 0.
    expect(Number(yearly(found, '2025-12-01', otherCurrency))).toBe(0);
  });

  it('reads today when no day is given', async () => {
    const found = await readAs(ownerId, companyId, null);
    const today = (await one<{ today: string }>(db, `select current_date::text as today`)).today;
    expect(found.find((row) => row.month === null)?.period_to).toBe(today);
  });

  it('answers a company with no contract with a zero on every row, in its currency', async () => {
    const empty = await newCompany(db, { name: 'No Agreements' });
    await asUser(db, empty.ownerId, () => db.query(`select enable_module($1, 'contracts')`, [empty.companyId]));
    const found = await readAs(empty.ownerId, empty.companyId, '2026-06-15');
    expect(found).toHaveLength(28);
    expect(new Set(found.map((row) => Number(row.amount)))).toEqual(new Set([0]));
  });

  it('is refused by name where the module is off, and to a stranger', async () => {
    const off = await newCompany(db, { name: 'Without Contracts' });
    expect(
      await asUser(db, off.ownerId, () => expectError(db, `select * from contracts.recurring_revenue($1)`, [off.companyId])),
    ).toMatch(/^contracts_module_not_enabled:/);
    const stranger = await newUser(db);
    expect(
      await asUser(db, stranger, () => expectError(db, `select * from contracts.recurring_revenue($1)`, [companyId])),
    ).toMatch(/^contracts_module_not_enabled:/);
  });
});
