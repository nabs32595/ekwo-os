import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EINVOICE_FORMATS, fiscalisationStatus, issueEinvoice, validateEinvoice, type Backend, type Row } from '@ekwo-ai/core';
import type { Pack, PackGolden } from '../packages/cli/src/index.js';
import { asUser, freshDatabase } from './helpers/db.js';
import { newCompany } from './helpers/factory.js';
import { replayScenario, type Replayed } from './helpers/golden-scenario.js';
import { packWhere } from './helpers/packs.js';
import { backendFor } from './mcp/helpers.js';

// The FatturaPA of every sale of a golden year, from the books and the pack.
//
// The pack is found by the profile it issues in, `fatturapa`, which is a
// format and not a country: the identifiers given to the parties below are
// the schemes that format reads (CF, SDI, PEC), and every Natura and regime
// asserted is read from the pack's fiscalisation regime. The company replays
// the pack's golden year, so every sale written is a sale the pack's own
// scenario booked — under each of its sale taxes.
//
// Every name, identifier and address here is invented, in the shapes the SdI
// checks.

const PROFILE = 'fatturapa';

const pack: Pack = packWhere(
  `issues in ${PROFILE}, under a clearance regime, with a golden year`,
  (candidate) =>
    candidate.documents.einvoice_profile === PROFILE &&
    candidate.documents.einvoice_fiscalisation?.kind === 'clearance' &&
    candidate.golden !== null,
);
const golden = pack.golden as PackGolden;
const regime = pack.documents.einvoice_fiscalisation as NonNullable<Pack['documents']['einvoice_fiscalisation']>;
const sales = golden.documents.filter((document) => document.type === 'sale_invoice' || document.type === 'sale_credit_note');

let db: PGlite;
let companyId: string;
let backend: Backend;
let replayed: Replayed;

const SELLER_CF = '12345678903';

beforeAll(async () => {
  db = await freshDatabase();
  const fixture = await newCompany(db, {
    country: pack.manifest.country,
    name: golden.name,
    chart: golden.chart,
    language: golden.language,
    fiscalYear: golden.fiscalYear,
  });
  companyId = fixture.companyId;
  await db.query(
    `update companies
        set legal_name = 'Invented Officina S.r.l.', vat_number = $2, address_line1 = 'Via Inventata 1',
            postal_code = '20121', city = 'Invented City', identifiers = $3
      where id = $1`,
    [companyId, `${pack.manifest.country}${SELLER_CF}`, { CF: SELLER_CF }],
  );
  await asUser(db, fixture.ownerId, () => db.query(`select enable_module($1, 'einvoicing')`, [companyId]));
  replayed = await replayScenario(db, companyId, golden);
  backend = backendFor(db, fixture.ownerId);

  // Every customer of the year gets an address of five digits and a tax
  // identifier: its VAT number where the scenario gives none, and, for those
  // in the company's own country, a seven-character Codice Destinatario.
  let n = 0;
  for (const contact of golden.contacts.filter((each) => each.type === 'customer')) {
    n += 1;
    const domestic = contact.country === pack.manifest.country;
    await db.query(
      `update contacts
          set address_line1 = 'Invented Street ' || $2::text, postal_code = '1010' || $2::text, city = 'Invented Town',
              vat_number = coalesce(vat_number, country || '9999999999' || $2::text), identifiers = $3
        where id = $1`,
      [replayed.contacts.get(contact.ref), String(n % 10), domestic ? { SDI: `INVENT${n % 10}` } : {}],
    );
  }
}, 300_000);

afterAll(async () => {
  await db.close();
});

describe(`every sale of the golden year of ${pack.slug}, written in ${PROFILE}`, () => {
  for (const sale of sales) {
    const tax = String(sale.lines[0]?.tax);
    it(`${sale.ref} (${tax}) breaks no check, and names the Natura and the regime the pack gives its tax`, async () => {
      const result = await validateEinvoice(backend, { document_id: replayed.documents.get(sale.ref) as string, include_file: true });
      expect(result['violations']).toEqual([]);
      expect(result['sendable']).toBe(true);
      const file = String(result['file']);
      const natura = regime.tax_attributes[tax]?.['fatturapa_natura'];
      if (natura === undefined) expect(file).not.toContain('<Natura>');
      else expect(file).toContain(`<Natura>${natura}</Natura>`);
      expect(file).toContain(`<RegimeFiscale>${regime.tax_attributes[tax]?.['fatturapa_regime_fiscale'] as string}</RegimeFiscale>`);
      expect(file).toContain(`<TipoDocumento>${sale.type === 'sale_credit_note' ? 'TD04' : 'TD01'}</TipoDocumento>`);
      const contact = golden.contacts.find((each) => each.ref === sale.contact);
      if (contact?.country !== pack.manifest.country) expect(file).toContain('<CodiceDestinatario>XXXXXXX</CodiceDestinatario>');
      expect(String(result['filename'])).toMatch(new RegExp(`^${pack.manifest.country}${SELLER_CF}_[0-9A-Z]{5}\\.xml$`));
    });
  }
});

describe('a sale issued under the clearance regime', () => {
  const first = sales.find((sale) => sale.type === 'sale_invoice') as (typeof sales)[number];

  it('is kept by the module, and the status names the brick that writes it', async () => {
    const result = await issueEinvoice(backend, { document_id: replayed.documents.get(first.ref) as string });
    expect(result['violations']).toEqual([]);
    expect(result['issue']).toMatchObject({ profile: PROFILE, brick: EINVOICE_FORMATS[PROFILE]?.brick, sendable: true });
    const status = await fiscalisationStatus(backend, companyId);
    expect(status['regime']).toMatchObject({ kind: 'clearance', format: PROFILE, brick: EINVOICE_FORMATS[PROFILE]?.brick });
    expect((status['missing'] as Row[]).map((d) => d['id'])).toContain(replayed.documents.get(first.ref));
  });

  it('is written with the check that names a customer the SdI cannot identify', async () => {
    const contact = replayed.contacts.get(first.contact) as string;
    await db.query(`update contacts set vat_number = null, identifiers = '{}' where id = $1`, [contact]);
    const result = await validateEinvoice(backend, { document_id: replayed.documents.get(first.ref) as string });
    expect((result['violations'] as { code: string }[]).map((v) => v.code)).toEqual(['00417']);
  });
});
