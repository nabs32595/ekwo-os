/**
 * The MCP tool `document_counts`: the documents of a company counted month by
 * month by type and status, and the customers invoiced in each month, read by
 * `document_counts_by_month()` as the person asking. The rule itself — which
 * status a document has, what is overdue, that a draft is in no row — is held
 * in `tests/overview_readings.test.ts`; this file holds the tool to the
 * function's answer, to the period it reads when none is given, to its
 * refusal and to the schema that has it.
 */

import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCHEMA_FEATURES, defaultPeriod } from '../../packages/core/src/index.js';
import { readTools } from '../../packages/mcp/src/index.js';
import { asUser, freshDatabase, one, rows } from '../helpers/db.js';
import { newCompany, newContact, newDocument, newUser } from '../helpers/factory.js';
import { packsWhere } from '../helpers/packs.js';
import type { Pack } from '../../packages/cli/src/index.js';
import { backendFor } from './helpers.js';

/** The first line of a golden sale invoice that names a tax and an account. */
function saleLineOf(pack: Pack): { tax: string; account: string } | null {
  for (const document of pack.golden?.documents ?? []) {
    if (document.type !== 'sale_invoice') continue;
    for (const line of document.lines) {
      if (line.tax && line.account) return { tax: line.tax, account: line.account };
    }
  }
  return null;
}

const pack = packsWhere('whose golden books a sale invoice', (p) => saleLineOf(p) !== null)[0]!;
const FROM = '2026-08-01';
const TO = '2026-09-30';

let db: PGlite;
let companyId: string;
let ownerId: string;
let strangerId: string;

interface Answer {
  period: { from: string; to: string };
  counts: { month: string; aggregate: string; doc_type: string; status: string | null; amount: number }[];
  note: string;
}

beforeAll(async () => {
  db = await freshDatabase();
  // The tool calls the function on a schema that says it has it
  // (`SCHEMA_FEATURES.document_counts`). Until the release that brings it
  // redefines `ekwo_schema_version()`, this database says the version it will
  // be; the last test reads it from an older one.
  await db.query(
    `create or replace function ekwo.ekwo_schema_version() returns text language sql immutable as $$ select '${SCHEMA_FEATURES.document_counts.since}'::text $$`,
  );
  strangerId = await newUser(db);
  const company = await newCompany(db, { country: pack.manifest.country, chart: pack.golden?.chart ?? null });
  companyId = company.companyId;
  ownerId = company.ownerId;
  const customer = await newContact(db, companyId, { name: 'Customer', country: pack.manifest.country });
  const line = saleLineOf(pack)!;
  // Two invoices posted in August, one left a draft in September.
  for (const [date, post] of [
    ['2026-08-03', true],
    ['2026-08-20', true],
    ['2026-09-10', false],
  ] as const) {
    const id = await newDocument(db, companyId, {
      docType: 'sale_invoice',
      contactId: customer,
      date,
      dueDate: '2099-12-31',
      lines: [{ unitPrice: 1_000, taxCode: line.tax, accountCode: line.account }],
    });
    if (post) await db.query(`select post_document($1)`, [id]);
  }
}, 120_000);

afterAll(async () => {
  await db.close();
});

describe('document_counts', () => {
  it('answers the rows of document_counts_by_month() over the period asked', async () => {
    const answer = (await readTools.documentCounts(backendFor(db, ownerId), { company_id: companyId, from: FROM, to: TO })) as Answer;
    expect(answer.period).toEqual({ from: FROM, to: TO });
    const direct = await asUser(db, ownerId, () =>
      rows(
        db,
        `select month::text, period_from::text, period_to::text, aggregate, doc_type, status, amount
           from document_counts_by_month($1, $2::date, $3::date)`,
        [companyId, FROM, TO],
      ),
    );
    expect(answer.counts).toEqual(direct);
    expect(answer.counts.map((row) => [row.month.slice(0, 10), row.aggregate, row.status, row.amount])).toEqual([
      ['2026-08-01', 'customers', null, 1],
      ['2026-08-01', 'documents', 'not_paid', 2],
      ['2026-09-01', 'customers', null, 0],
    ]);
    expect(answer.note).toContain('Drafts');
  });

  it('reads the financial year that holds today, to today, when no period is given', async () => {
    const backend = backendFor(db, ownerId);
    const { from, to } = await defaultPeriod(backend, companyId);
    const answer = (await readTools.documentCounts(backend, await readTools.inPeriod(backend, { company_id: companyId }))) as Answer;
    expect(answer.period).toEqual({ from, to });
    expect(to).toBe(new Date().toISOString().slice(0, 10));
  });

  it('refuses by name whoever may not read the documents', async () => {
    await expect(
      readTools.documentCounts(backendFor(db, strangerId), { company_id: companyId, from: FROM, to: TO }),
    ).rejects.toThrow(/not_allowed|unknown_company/);
  });

  it('is refused by name on a schema older than the one that brought it', async () => {
    const definition = (
      await one<{ definition: string }>(
        db,
        `select pg_get_functiondef('ekwo.ekwo_schema_version()'::regprocedure) as definition`,
      )
    ).definition;
    await db.query(
      `create or replace function ekwo.ekwo_schema_version() returns text language sql immutable as $$ select '0.35.0'::text $$`,
    );
    try {
      await expect(
        readTools.documentCounts(backendFor(db, ownerId), { company_id: companyId, from: FROM, to: TO }),
      ).rejects.toThrow(new RegExp(`schema_too_old_for: document_counts_by_month\\(\\) needs schema ${SCHEMA_FEATURES.document_counts.since.replace(/\./g, '\\.')}`));
    } finally {
      await db.query(definition);
    }
  });
});
