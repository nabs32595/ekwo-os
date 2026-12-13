import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, expectError, freshDatabase, one, rows, withoutTrigger } from '../../../tests/helpers/db.js';
import { newCompany, newContact } from '../../../tests/helpers/factory.js';

// Ending a contract asks for the day it ended: `contracts.complete_contract()`
// refuses, by name, a contract written into a state that is over with no
// `ends_on`. The readings of the module then find a contract that ran with
// no end in force until the day it ended, and a customer who leaves keeps the
// months it was under contract. A contract ended without its day before the
// rule is not rewritten, and is still edited as it stands.

let db: PGlite;
let companyId: string;
let ownerId: string;
let currency: string;
let leaving: string;
let earlier: string;
let leavingId: string;

type Contract = Record<string, unknown>;

async function upsert(number: string, patch: Record<string, unknown>): Promise<Contract> {
  return asUser(db, ownerId, () =>
    one<Contract>(db, `select number, state, ends_on::text, notes from contracts.upsert_contract($1, $2, $3)`, [
      companyId,
      number,
      patch,
    ]),
  );
}

async function refused(number: string, patch: Record<string, unknown>): Promise<string> {
  return asUser(db, ownerId, () =>
    expectError(db, `select contracts.upsert_contract($1, $2, $3)`, [companyId, number, patch]),
  );
}

async function amend(contractId: string, changes: Record<string, unknown>): Promise<void> {
  await asUser(db, ownerId, () =>
    db.query(`select contracts.amend($1, $2, 'Terminated', date '2026-03-15', $3)`, [companyId, contractId, changes]),
  );
}

beforeAll(async () => {
  db = await freshDatabase();
  ({ companyId, ownerId } = await newCompany(db, { name: 'Ended Agreements' }));
  await asUser(db, ownerId, () => db.query(`select enable_module($1, 'contracts')`, [companyId]));
  currency = (await one<{ code: string }>(db, `select currency_code as code from companies where id = $1`, [companyId])).code;
  leaving = await newContact(db, companyId, { name: 'Leaving Customer' });
  earlier = await newContact(db, companyId, { name: 'Earlier Customer' });

  // Open-ended from 1 January, 100 a month: it runs until it is terminated.
  leavingId = (
    await asUser(db, ownerId, () =>
      one<{ id: string }>(db, `select id from contracts.upsert_contract($1, 'E-RUN', $2)`, [
        companyId,
        { contact_id: leaving, name: 'Support', kind: 'subscription', direction: 'sale', state: 'active', starts_on: '2026-01-01' },
      ]),
    )
  ).id;
  await asUser(db, ownerId, () =>
    db.query(`select contracts.upsert_schedule($1, $2, null, $3)`, [
      companyId,
      leavingId,
      { name: 'Support', unit_price: '100', frequency: 'monthly', next_on: '2026-01-01' },
    ]),
  );

  // Terminated before the rule, with no end written: the row as an older
  // installation holds it, its end taken away past the trigger.
  await upsert('E-OLD', {
    contact_id: earlier,
    name: 'Old support',
    kind: 'subscription',
    direction: 'sale',
    state: 'terminated',
    starts_on: '2025-01-01',
    ends_on: '2025-12-31',
  });
  await withoutTrigger(db, 'contracts.contracts', 'contracts_contracts_complete', () =>
    db.query(`update contracts.contracts set ends_on = null where company_id = $1 and number = 'E-OLD'`, [companyId]),
  );
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('ending a contract', () => {
  it('refuses, by name, a contract created over without the day it ended', async () => {
    for (const state of ['terminated', 'expired']) {
      expect(
        await refused(`E-NEW-${state}`, {
          contact_id: leaving,
          name: 'Created over',
          kind: 'service',
          direction: 'sale',
          state,
          starts_on: '2026-01-01',
        }),
      ).toMatch(/^contracts_end_date_needed: contract E-NEW-\w+ is \w+ without the day it ended; give its end date \(ends_on\)/);
    }
  });

  it('refuses a running contract terminated without its end, through upsert_contract() and amend() alike', async () => {
    expect(await refused('E-RUN', { state: 'terminated' })).toMatch(/^contracts_end_date_needed:/);
    expect(
      await asUser(db, ownerId, () =>
        expectError(db, `select contracts.amend($1, $2, 'Terminated', date '2026-03-15', '{"state": "terminated"}')`, [
          companyId,
          leavingId,
        ]),
      ),
    ).toMatch(/^contracts_end_date_needed:/);
    expect((await upsert('E-RUN', {})).state).toBe('active');
  });

  it('takes a contract terminated with the day it ended', async () => {
    await amend(leavingId, { state: 'terminated', ends_on: '2026-03-15' });
    expect(await upsert('E-RUN', {})).toMatchObject({ state: 'terminated', ends_on: '2026-03-15' });
  });

  it('refuses the end of a contract over taken away', async () => {
    expect(await refused('E-RUN', { ends_on: null })).toMatch(/^contracts_end_date_needed:/);
  });
});

describe('a contract ended with its day', () => {
  it('counts its party in force in every month up to that day, and in none after', async () => {
    const found = await asUser(db, ownerId, () =>
      rows<{ month: string; amount: number }>(
        db,
        `select month::text, amount from contracts.counts_by_month($1, date '2026-01-01', date '2026-05-31')
          where aggregate = 'contacts_in_force' and direction = 'sale' order by month`,
        [companyId],
      ),
    );
    expect(found.map((row) => [row.month, row.amount])).toEqual([
      ['2026-01-01', 1],
      ['2026-02-01', 1],
      ['2026-03-01', 1],
      ['2026-04-01', 0],
      ['2026-05-01', 0],
    ]);
  });

  it('brings its schedule into the recurring revenue of the months before it, and out after', async () => {
    const found = await asUser(db, ownerId, () =>
      rows<{ month: string | null; amount: string }>(
        db,
        `select month::text, amount::text from contracts.recurring_revenue($1, date '2026-06-15')
          where aggregate = 'annual_recurring_revenue' and currency_code = $2`,
        [companyId, currency],
      ),
    );
    const at = (month: string | null): string | undefined => found.find((row) => row.month === month)?.amount;
    // At the end of January and of February it runs: 100 × 12. At the end of
    // March it ended on the 15th, and on the day read it is long over.
    expect([at('2025-12-01'), at('2026-01-01'), at('2026-02-01'), at('2026-03-01'), at(null)]).toEqual([
      '0.00',
      '1200.00',
      '1200.00',
      '0.00',
      '0.00',
    ]);
  });
});

describe('a contract ended without its day before the rule', () => {
  it('is still edited as it stands, and is in force in no month until it is given its end', async () => {
    expect(await upsert('E-OLD', { notes: 'Archived with its customer file' })).toMatchObject({
      state: 'terminated',
      ends_on: null,
      notes: 'Archived with its customer file',
    });
    const inForce = async (): Promise<number> =>
      (
        await asUser(db, ownerId, () =>
          one<{ amount: number }>(
            db,
            `select amount from contracts.counts_by_month($1, date '2025-06-01', date '2025-06-30')
              where aggregate = 'contacts_in_force' and direction = 'sale'`,
            [companyId],
          ),
        )
      ).amount;
    expect(await inForce()).toBe(0);
    expect(await upsert('E-OLD', { ends_on: '2025-12-31' })).toMatchObject({ state: 'terminated', ends_on: '2025-12-31' });
    expect(await inForce()).toBe(1);
  });
});
