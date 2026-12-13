/**
 * The contracts tools, over the protocol and against the real schema.
 *
 * What the module decides — which period is due, what a renewal extends to,
 * who may issue — is `modules/contracts/tests`. What is asked here is that a
 * model reaches it whole: the toolset is offered only where `ekwo.modules`
 * carries the module, each tool calls its function and hands back what the
 * function returned, and a refusal of the schema reaches the model under its
 * own name. The currency and the tax are the company's, read and never named.
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildServer, installedModules, type Backend } from '../../packages/mcp/src/index.js';
import { asUser, freshDatabase, one, rows } from '../helpers/db.js';
import { newCompany, newContact } from '../helpers/factory.js';
import { backendFor, record } from './helpers.js';

let db: PGlite;
let backend: Backend;
let companyId: string;
let ownerId: string;
let currency: string;
let customerId: string;
let taxCode: string;
let templateId: string;
let client: Client;

async function connect(modules: readonly string[]): Promise<Client> {
  const next = new Client({ name: 'test', version: '0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([buildServer(backend, { modules }).connect(b), next.connect(a)]);
  return next;
}

async function call(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const result = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    content: { text: string }[];
  };
  const text = result.content[0]?.text ?? '';
  if (result.isError === true) throw new Error(text);
  return record(JSON.parse(text));
}

beforeAll(async () => {
  db = await freshDatabase();
  ({ companyId, ownerId } = await newCompany(db, { name: 'Contrats Outils' }));
  currency = (await one<{ currency_code: string }>(db, `select currency_code from companies where id = $1`, [companyId]))
    .currency_code;
  customerId = await newContact(db, companyId, { name: 'Northwind Trading', type: 'customer' });
  taxCode = (
    await one<{ code: string }>(
      db,
      `select code from taxes where company_id = $1 and applies_to in ('sale', 'both') and amount_type = 'percent'
        order by amount desc, sequence, code limit 1`,
      [companyId],
    )
  ).code;
  await asUser(db, ownerId, async () => {
    await db.query(`select enable_module($1, 'contracts')`, [companyId]);
    templateId = (
      await one<{ id: string }>(
        db,
        `insert into contracts.templates (company_id, name, category, format, html, variables, schedule)
         values ($1, 'Maintenance', 'services', 'html', '<p>For {{buyer}}</p>',
                 '[{"key": "buyer", "label": "Buyer", "required": true}]', $2) returning id`,
        [companyId, JSON.stringify([{ name: 'Maintenance', unit_price: '80', frequency: 'monthly', tax_code: taxCode }])],
      )
    ).id;
  });
  backend = backendFor(db, ownerId);
  client = await connect(['contracts']);
});

afterAll(async () => {
  await client.close();
  await db.close();
});

describe('the contracts toolset', () => {
  it('is offered where ekwo.modules carries contracts, under its prefix, and not otherwise', async () => {
    expect(await installedModules(backend)).toContain('contracts');
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names.filter((name) => name.startsWith('contracts_')).length).toBe(10);
    expect(names).toContain('contracts_counts');
    expect(names).toContain('contracts_recurring_revenue');
    const without = await connect(['budgets']);
    const offered = (await without.listTools()).tools.map((tool) => tool.name);
    expect(offered.filter((name) => name.startsWith('contracts_'))).toEqual([]);
    await without.close();
  });

  it('carries a contract from its writing to the drafts it issues', async () => {
    const written = await call('contracts_upsert', {
      company_id: companyId,
      number: 'CTR-1',
      patch: {
        contact_id: customerId,
        name: 'Hosting',
        kind: 'subscription',
        direction: 'sale',
        state: 'active',
        starts_on: '2026-01-01',
        ends_on: '2026-12-31',
        notice_days: 60,
      },
    });
    const contract = written['contract'] as Record<string, unknown>;
    expect(contract).toMatchObject({ number: 'CTR-1', currency_code: currency, state: 'active' });

    const scheduled = await call('contracts_schedule', {
      company_id: companyId,
      contract_id: contract['id'],
      patch: { name: 'Hosting', unit_price: '120', tax_code: taxCode, frequency: 'monthly', next_on: '2026-01-01' },
    });
    expect(scheduled['schedule']).toMatchObject({ name: 'Hosting', frequency: 'monthly' });

    const due = await call('contracts_deadlines', { company_id: companyId, kinds: ['next_issue', 'notice'] });
    expect((due['deadlines'] as { kind: string; due_on: string }[]).map((d) => [d.kind, d.due_on])).toEqual([
      ['next_issue', '2026-01-01'],
      ['notice', '2026-11-02'],
    ]);

    const issued = await call('contracts_issue_due', { company_id: companyId, on_date: '2026-02-15' });
    expect(issued['count']).toBe(2);
    const again = await call('contracts_issue_due', { company_id: companyId, on_date: '2026-02-15' });
    expect(again['count']).toBe(0);

    const card = await call('contracts_card', { company_id: companyId, contract_id: contract['id'] });
    expect((card['issues'] as { state: string }[]).map((i) => i.state)).toEqual(['draft', 'draft']);

    const amended = await call('contracts_amend', {
      company_id: companyId,
      contract_id: contract['id'],
      summary: 'Ends a month later',
      effective_on: '2026-03-01',
      changes: { ends_on: '2027-01-31' },
    });
    expect(amended['amendment']).toMatchObject({ number: 1, kind: 'amendment' });

    const listed = await call('contracts_list', { company_id: companyId, templates: true });
    expect((listed['contracts'] as { number: string }[]).map((c) => c.number)).toEqual(['CTR-1']);
    expect((listed['templates'] as { name: string }[]).map((t) => t.name)).toEqual(['Maintenance']);
  });

  it('makes a draft of a template, with the clauses filled in', async () => {
    const made = await call('contracts_from_template', {
      company_id: companyId,
      template_id: templateId,
      contact_id: customerId,
      number: 'CTR-2',
      direction: 'sale',
      kind: 'service',
      starts_on: '2026-06-01',
      values: { buyer: 'Northwind Trading' },
    });
    expect(made['html']).toBe('<p>For Northwind Trading</p>');
    expect(made['contract']).toMatchObject({ number: 'CTR-2', state: 'draft' });
  });

  it('says when the list of contracts was cut by its limit', async () => {
    const all = await call('contracts_list', { company_id: companyId });
    expect(all).toMatchObject({ count: 2, truncated: false });
    const cut = await call('contracts_list', { company_id: companyId, limit: 1 });
    expect(cut).toMatchObject({ count: 1, truncated: true });
    expect((cut['contracts'] as { number: string }[]).map((c) => c.number)).toEqual(['CTR-1']);
    expect(await call('contracts_list', { company_id: companyId, limit: 2 })).toMatchObject({ count: 2, truncated: false });
  });

  it('counts the contracts and the customers under contract, as the function does, over the period asked', async () => {
    const counted = await call('contracts_counts', { company_id: companyId, from: '2026-03-01', to: '2026-04-30' });
    expect(counted).toMatchObject({ period: { from: '2026-03-01', to: '2026-04-30' }, available: true });
    const direct = await asUser(db, ownerId, () =>
      rows(
        db,
        `select month::text, period_from::text, period_to::text, aggregate, direction, state, amount
           from contracts.counts_by_month($1, '2026-03-01', '2026-04-30')`,
        [companyId],
      ),
    );
    expect(counted['counts']).toEqual(direct);
    // CTR-1 runs through 2026 for its one customer.
    const inForce = (counted['counts'] as { aggregate: string; direction: string; month: string | null; amount: number }[])
      .filter((row) => row.aggregate === 'contacts_in_force' && row.direction === 'sale')
      .map((row) => row.amount);
    expect(inForce).toEqual([1, 1]);
  });

  it('reads the financial year that holds today, to today, when no period is given', async () => {
    const counted = await call('contracts_counts', { company_id: companyId });
    expect((counted['period'] as { to: string }).to).toBe(new Date().toISOString().slice(0, 10));
  });

  it('answers absent, never an error, where the module of this database does not count yet', async () => {
    const definition = (
      await one<{ definition: string }>(
        db,
        `select pg_get_functiondef('contracts.counts_by_month(uuid, date, date)'::regprocedure) as definition`,
      )
    ).definition;
    await db.query(`drop function contracts.counts_by_month(uuid, date, date)`);
    try {
      expect(await call('contracts_counts', { company_id: companyId, from: '2026-03-01', to: '2026-04-30' })).toMatchObject({
        available: false,
        counts: [],
      });
    } finally {
      await db.query(definition);
      await db.query(`grant execute on function contracts.counts_by_month(uuid, date, date) to authenticated, service_role`);
    }
  });

  it('reads the recurring revenue of the contracts as the function does, on the day asked', async () => {
    const read = await call('contracts_recurring_revenue', { company_id: companyId, on: '2026-04-30' });
    expect(read).toMatchObject({ on: '2026-04-30', available: true });
    const direct = await asUser(db, ownerId, () =>
      rows(
        db,
        `select month::text, period_from::text, period_to::text, aggregate, currency_code, amount::text
           from contracts.recurring_revenue($1, '2026-04-30')`,
        [companyId],
      ),
    );
    // The same rows; an amount compared as the figure it is, however the transport writes its decimals.
    const figures = (found: Record<string, unknown>[]): Record<string, unknown>[] => found.map((row) => ({ ...row, amount: Number(row['amount']) }));
    expect(figures(read['revenue'] as Record<string, unknown>[])).toEqual(figures(direct as Record<string, unknown>[]));
    // CTR-1 invoices Hosting at 120 a month: 1 440 a year, in the company's currency.
    const day = (read['revenue'] as { month: string | null; aggregate: string; currency_code: string; amount: unknown }[]).find(
      (row) => row.month === null && row.aggregate === 'annual_recurring_revenue' && row.currency_code === currency,
    );
    expect(Number(day?.amount)).toBe(1440);
  });

  it('reads the recurring revenue today when no day is given, and answers absent where the function is not there', async () => {
    const today = await call('contracts_recurring_revenue', { company_id: companyId });
    expect(today['on']).toBe(
      (await one<{ today: string }>(db, `select current_date::text as today`)).today,
    );
    const definition = (
      await one<{ definition: string }>(
        db,
        `select pg_get_functiondef('contracts.recurring_revenue(uuid, date)'::regprocedure) as definition`,
      )
    ).definition;
    await db.query(`drop function contracts.recurring_revenue(uuid, date)`);
    try {
      expect(await call('contracts_recurring_revenue', { company_id: companyId })).toMatchObject({
        available: false,
        revenue: [],
      });
    } finally {
      await db.query(definition);
      await db.query(`grant execute on function contracts.recurring_revenue(uuid, date) to authenticated, service_role`);
    }
  });

  it('hands the schema\'s refusals to the model under their own names', async () => {
    await expect(
      call('contracts_upsert', { company_id: companyId, number: 'CTR-1', patch: { colour: 'blue' } }),
    ).rejects.toThrow(/contracts_unknown_field/);
    // Ending a contract asks for the day it ended, from the tool as from the function.
    await expect(
      call('contracts_upsert', {
        company_id: companyId,
        number: 'CTR-4',
        patch: { contact_id: customerId, name: 'Ended', kind: 'service', direction: 'sale', state: 'terminated', starts_on: '2026-01-01' },
      }),
    ).rejects.toThrow(/contracts_end_date_needed: contract CTR-4 is terminated without the day it ended/);
    await expect(
      call('contracts_from_template', {
        company_id: companyId,
        template_id: templateId,
        contact_id: customerId,
        number: 'CTR-3',
        direction: 'sale',
        kind: 'service',
        starts_on: '2026-06-01',
      }),
    ).rejects.toThrow(/contracts_missing_variable/);
  });
});
