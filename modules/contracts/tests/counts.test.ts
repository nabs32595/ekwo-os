import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, expectError, freshDatabase, rows, withoutTrigger } from '../../../tests/helpers/db.js';
import { newCompany, newContact, newUser } from '../../../tests/helpers/factory.js';

// `contracts.counts_by_month()` counts the contracts of a company by state as
// the module holds them, and the parties with a contract in force in each
// month. Each contract below is written for one case of "in force" the
// function documents; the months asked run from January to April 2026.

let db: PGlite;
let companyId: string;
let ownerId: string;

interface Counted {
  month: string | null;
  period_from: string | null;
  period_to: string | null;
  aggregate: string;
  direction: string;
  state: string | null;
  amount: number;
}

async function countsAs(userId: string, company: string, from: string, to: string): Promise<Counted[]> {
  return asUser(db, userId, () =>
    rows<Counted>(
      db,
      `select month::text, period_from::text, period_to::text, aggregate, direction, state, amount
         from contracts.counts_by_month($1, $2::date, $3::date)`,
      [company, from, to],
    ),
  );
}

/** A contract written as it stands, past the trigger's checks of a move: the module's own table. */
async function contract(
  company: string,
  contact: string,
  number: string,
  fields: {
    direction?: string;
    state: string;
    starts_on?: string | null;
    signed_on?: string | null;
    ends_on?: string | null;
    renewal?: string;
  },
): Promise<void> {
  await db.query(
    `insert into contracts.contracts (company_id, contact_id, number, name, kind, direction, state,
                                      starts_on, signed_on, ends_on, renewal)
     values ($1, $2, $3, $3, 'service', $4::contracts.direction, $5::contracts.contract_state, $6, $7, $8,
             $9::contracts.renewal)`,
    [
      company,
      contact,
      number,
      fields.direction ?? 'sale',
      fields.state,
      fields.starts_on ?? null,
      fields.signed_on ?? null,
      fields.ends_on ?? null,
      fields.renewal ?? 'none',
    ],
  );
}

const inForce = (found: Counted[], direction: string): Array<[string | null, number]> =>
  found.filter((row) => row.aggregate === 'contacts_in_force' && row.direction === direction).map((row) => [row.month, row.amount]);

beforeAll(async () => {
  db = await freshDatabase();
  ({ companyId, ownerId } = await newCompany(db, { name: 'Counted Agreements' }));
  await asUser(db, ownerId, () => db.query(`select enable_module($1, 'contracts')`, [companyId]));
  const [a, b, c, d, e] = [
    await newContact(db, companyId, { name: 'Customer A' }),
    await newContact(db, companyId, { name: 'Customer B' }),
    await newContact(db, companyId, { name: 'Customer C' }),
    await newContact(db, companyId, { name: 'Customer D' }),
    await newContact(db, companyId, { name: 'Customer E' }),
  ];
  const supplier = await newContact(db, companyId, { name: 'Supplier', type: 'supplier' });

  // A: running from 15 January to 31 March.
  await contract(companyId, a, 'S-1', { state: 'active', starts_on: '2026-01-15', ends_on: '2026-03-31' });
  // A again, renewed tacitly past the end it names: A is counted once a month.
  await contract(companyId, a, 'S-2', { state: 'active', starts_on: '2025-01-01', ends_on: '2025-12-31', renewal: 'tacit' });
  // B: signed on 10 February, no start and no end — it runs on from its signature.
  await contract(companyId, b, 'S-3', { state: 'signed', signed_on: '2026-02-10' });
  // C: over with no end written, and still being agreed: never in force. The
  // module refuses a contract ended without its end since
  // 20261212090000; S-4 is one written before, its end taken away past the
  // trigger as an older installation holds it.
  await contract(companyId, c, 'S-4', { state: 'terminated', starts_on: '2026-01-01', ends_on: '2026-01-31' });
  await withoutTrigger(db, 'contracts.contracts', 'contracts_contracts_complete', () =>
    db.query(`update contracts.contracts set ends_on = null where company_id = $1 and number = 'S-4'`, [companyId]),
  );
  await contract(companyId, c, 'S-5', { state: 'draft', starts_on: '2026-01-01' });
  // D: expired at the end of January.
  await contract(companyId, d, 'S-6', { state: 'expired', starts_on: '2025-06-01', ends_on: '2026-01-31' });
  // E: over, with neither a start nor a signature: counted in its state, in force in no month.
  await contract(companyId, e, 'S-7', { state: 'expired', ends_on: '2026-02-28' });
  // The supplier, on the other side.
  await contract(companyId, supplier, 'P-1', { direction: 'purchase', state: 'active', starts_on: '2026-03-01' });
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('contracts.counts_by_month()', () => {
  it('counts the parties with a contract in force, month by month and side by side', async () => {
    const found = await countsAs(ownerId, companyId, '2026-01-01', '2026-04-30');
    // January: A (from the 15th, and renewed tacitly) and D. February: A, B.
    // March: A, B. April: A runs on by its tacit renewal, B with no end.
    expect(inForce(found, 'sale')).toEqual([
      ['2026-01-01', 2],
      ['2026-02-01', 2],
      ['2026-03-01', 2],
      ['2026-04-01', 2],
    ]);
    expect(inForce(found, 'purchase')).toEqual([
      ['2026-01-01', 0],
      ['2026-02-01', 0],
      ['2026-03-01', 1],
      ['2026-04-01', 1],
    ]);
    const april = found.find((row) => row.month === '2026-04-01');
    expect([april?.period_from, april?.period_to]).toEqual(['2026-04-01', '2026-04-30']);
  });

  it('reads a contract with no end as in force, and one over with neither a start nor a signature in no month', async () => {
    // Years later, every dated contract has ended: A runs on by its tacit renewal, B with no end.
    const later = await countsAs(ownerId, companyId, '2030-06-01', '2030-06-30');
    expect(inForce(later, 'sale')).toEqual([['2030-06-01', 2]]);
    // E is in no month, though its end falls inside the range.
    const february = await countsAs(ownerId, companyId, '2026-02-01', '2026-02-28');
    expect(inForce(february, 'sale')).toEqual([['2026-02-01', 2]]);
  });

  it('counts every contract and every party by state, as the module holds them today', async () => {
    const found = await countsAs(ownerId, companyId, '2026-01-01', '2026-01-31');
    const today = found.filter((row) => row.month === null).map((row) => [row.aggregate, row.direction, row.state, row.amount]);
    const byState = await rows<{ direction: string; state: string; contracts: number; contacts: number }>(
      db,
      `select direction::text, state::text, count(*)::integer as contracts, count(distinct contact_id)::integer as contacts
         from contracts.contracts where company_id = $1 group by 1, 2 order by 1, 2`,
      [companyId],
    );
    expect(today).toEqual([
      ...byState.map((row) => ['contacts', row.direction, row.state, row.contacts]),
      ...byState.map((row) => ['contracts', row.direction, row.state, row.contracts]),
    ]);
    // The sale side has A twice under active, counted once among the parties.
    expect(today).toContainEqual(['contracts', 'sale', 'active', 2]);
    expect(today).toContainEqual(['contacts', 'sale', 'active', 1]);
  });

  it('counts more contracts than a list gives, none cut', async () => {
    const bulk = await newCompany(db, { name: 'Many Agreements' });
    await asUser(db, bulk.ownerId, () => db.query(`select enable_module($1, 'contracts')`, [bulk.companyId]));
    await db.query(
      `insert into contacts (company_id, name, contact_type, country, payment_terms_days)
       select $1, 'Bulk ' || g, 'customer', (select fiscal_country from companies where id = $1), 30
         from generate_series(1, 520) g`,
      [bulk.companyId],
    );
    await db.query(
      `insert into contracts.contracts (company_id, contact_id, number, name, kind, direction, state, starts_on)
       select k.company_id, k.id, 'B-' || k.name, k.name, 'subscription', 'sale', 'active', date '2026-01-01'
         from contacts k where k.company_id = $1`,
      [bulk.companyId],
    );
    const found = await countsAs(bulk.ownerId, bulk.companyId, '2026-01-01', '2026-01-31');
    expect(found.find((row) => row.aggregate === 'contracts' && row.direction === 'sale')?.amount).toBe(520);
    expect(inForce(found, 'sale')).toEqual([['2026-01-01', 520]]);
  });

  it('answers an empty company with a zero for each month and side, and no state', async () => {
    const empty = await newCompany(db, { name: 'No Agreements' });
    await asUser(db, empty.ownerId, () => db.query(`select enable_module($1, 'contracts')`, [empty.companyId]));
    const found = await countsAs(empty.ownerId, empty.companyId, '2026-01-01', '2026-02-28');
    expect(found.map((row) => [row.aggregate, row.month, row.direction, row.amount])).toEqual([
      ['contacts_in_force', '2026-01-01', 'purchase', 0],
      ['contacts_in_force', '2026-01-01', 'sale', 0],
      ['contacts_in_force', '2026-02-01', 'purchase', 0],
      ['contacts_in_force', '2026-02-01', 'sale', 0],
    ]);
  });

  it('is refused by name where the module is off, to a stranger, and on a period that is not one', async () => {
    const off = await newCompany(db, { name: 'Without Contracts' });
    expect(
      await asUser(db, off.ownerId, () =>
        expectError(db, `select * from contracts.counts_by_month($1, '2026-01-01', '2026-01-31')`, [off.companyId]),
      ),
    ).toMatch(/^contracts_module_not_enabled:/);
    const stranger = await newUser(db);
    expect(
      await asUser(db, stranger, () =>
        expectError(db, `select * from contracts.counts_by_month($1, '2026-01-01', '2026-01-31')`, [companyId]),
      ),
    ).toMatch(/^contracts_module_not_enabled:/);
    expect(
      await asUser(db, ownerId, () =>
        expectError(db, `select * from contracts.counts_by_month($1, '2026-02-01', '2026-01-31')`, [companyId]),
      ),
    ).toMatch(/^contracts_invalid_period:/);
  });
});
