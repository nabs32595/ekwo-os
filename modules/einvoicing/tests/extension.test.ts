import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EINVOICE_FORMATS, validateEinvoice } from '@ekwo-ai/core';
import { freshDatabase, one } from '../../../tests/helpers/db.js';
import { decimal, packIssuing, profileOf, sale, seller, type Seller } from './helpers.js';

// A profile that extends EN 16931 in UBL: the invoice of the public
// e-invoicing solution of the AEAT, `aeat-ubl`, written by a brick built on
// the Peppol one. Taken by the name of its profile, as the other tests of
// this module take theirs, and booked in the first pack that declares it.
//
// What is asserted is the chain — a posted sale, the three views, the brick,
// the file read back against the books — and the one fact the books do not
// hold: why a credit note corrects, which the file names as missing rather
// than invent.

const PROFILE = 'aeat-ubl';

let db: PGlite;
let s: Seller;

beforeAll(async () => {
  db = await freshDatabase();
  s = await seller(db, packIssuing(PROFILE), 'Extension Seller');
  // The annex asks a province of every party in the country, and a tax
  // identifier of the buyer: the books of the fixture carry neither.
  const country = s.pack.manifest.country;
  await db.query(`update companies set region = 'Demo Province' where id = $1`, [s.companyId]);
  await db.query(`update contacts set region = 'Demo Province', vat_number = $2 where id = $1`, [s.customerId, `${country}888888888`]);
}, 300_000);

afterAll(async () => {
  await db.close();
});

/** An amount of the file, read back as the decimal it says. */
function amountIn(xml: string, element: string): string | null {
  const match = new RegExp(`<cbc:${element}(?: [^>]*)?>(-?[0-9.]+)</cbc:${element}>`).exec(xml);
  return match === null ? null : decimal(match[1] as string);
}

const totalsOf = (documentId: string) =>
  one<{ amount_untaxed: string; amount_tax: string; amount_total: string }>(
    db,
    `select amount_untaxed::text, amount_tax::text, amount_total::text from documents where id = $1`,
    [documentId],
  );

describe('a posted invoice and a credit note, in a profile that extends EN 16931 in UBL', () => {
  it('writes the invoice the books posted, breaking no rule', async () => {
    expect(profileOf(s.pack)).toBe(PROFILE);
    const invoice = await sale(db, s, { date: '2026-11-02' });
    const produced = await validateEinvoice(s.backend, { document_id: invoice, include_file: true });
    expect(produced['violations']).toEqual([]);
    expect(produced['brick']).toBe('@ekwo-ai/aeat-ubl');
    const file = produced['file'] as string;
    expect(file).toContain(EINVOICE_FORMATS[PROFILE]?.specification);
    const books = await totalsOf(invoice);
    expect(amountIn(file, 'TaxExclusiveAmount')).toBe(decimal(books.amount_untaxed));
    expect(amountIn(file, 'TaxInclusiveAmount')).toBe(decimal(books.amount_total));
    expect(amountIn(file, 'TaxAmount')).toBe(decimal(books.amount_tax));
  });

  it('writes a credit note as a corrected invoice, its amounts the books\' with the sign turned, and names why it corrects as missing', async () => {
    const invoice = await sale(db, s, { date: '2026-11-02' });
    const credit = await sale(db, s, {
      docType: 'sale_credit_note',
      credits: invoice,
      date: '2026-11-20',
      lines: [{ name: 'Returned licence', quantity: '1', price: '100.00' }],
    });
    const produced = await validateEinvoice(s.backend, { document_id: credit, include_file: true });
    expect((produced['violations'] as { code: string }[]).map((each) => each.code)).toEqual(['SPFE-CORE-51']);
    expect(produced['sendable']).toBe(false);
    const file = produced['file'] as string;
    expect(file).toContain('<cbc:InvoiceTypeCode>384</cbc:InvoiceTypeCode>');
    expect(file).not.toContain('<CreditNote');
    const books = await totalsOf(credit);
    expect(amountIn(file, 'TaxInclusiveAmount')).toBe(decimal(`-${books.amount_total}`));
    const number = await one<{ number: string }>(db, `select number from documents where id = $1`, [invoice]);
    expect(file).toContain(`<cbc:ID>${number.number}</cbc:ID>`);
  });
});
