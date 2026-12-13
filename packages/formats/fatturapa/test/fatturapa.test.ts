import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FATTURAPA, FatturaPAError, progressiveOf } from '../src/index.js';
import { b2b, b2c, creditNote, exempt, foreign, publicAdministration, reverseCharge } from './fixtures.js';

const here = dirname(fileURLToPath(import.meta.url));
const tag = (xml: string, name: string): string[] => [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, 'g'))].map((m) => m[1] as string);

describe('the file of a posted sale', () => {
  it('a domestic B2B invoice is TD01, FPR12, to the Codice Destinatario of the customer, named under the SdI convention', () => {
    const written = FATTURAPA.write(b2b());
    expect(written.violations).toEqual([]);
    expect(written).toMatchObject({ formato: 'FPR12', tipoDocumento: 'TD01', requiresSignature: false, filename: 'IT12345678903_00001.xml' });
    expect(tag(written.content, 'CodiceDestinatario')).toEqual(['ABC1234']);
    expect(tag(written.content, 'TipoDocumento')).toEqual(['TD01']);
    expect(tag(written.content, 'RegimeFiscale')).toEqual(['RF01']);
    // A section of the books is not a line of the file.
    expect(tag(written.content, 'NumeroLinea')).toEqual(['1']);
  });

  it('matches its golden file, byte for byte', () => {
    const golden = readFileSync(join(here, 'fixtures', 'IT12345678903_00001.xml'), 'utf8');
    expect(FATTURAPA.write(b2b()).content).toBe(golden);
  });

  it('a B2C invoice names the customer by its Codice Fiscale, and 0000000 where the SdI knows no channel', () => {
    const written = FATTURAPA.write(b2c());
    expect(written.violations).toEqual([]);
    expect(tag(written.content, 'CodiceDestinatario')).toEqual(['0000000']);
    expect(tag(written.content, 'CodiceFiscale')).toEqual(['12345678903', 'SMPGLI80A41H501X']);
    expect(written.content).not.toContain('<PECDestinatario>');
    // One IdFiscaleIVA, the company's.
    expect(written.content.match(/<IdFiscaleIVA>/g)).toHaveLength(1);
  });

  it('a recipient reached by PEC gets 0000000 and its address', () => {
    const written = FATTURAPA.write(exempt());
    expect(tag(written.content, 'CodiceDestinatario')).toEqual(['0000000']);
    expect(tag(written.content, 'PECDestinatario')).toEqual(['fatture@sanzeno.example']);
  });

  it('a credit note is TD04 and names the invoice it credits', () => {
    const written = FATTURAPA.write(creditNote());
    expect(written.violations).toEqual([]);
    expect(written.tipoDocumento).toBe('TD04');
    expect(written.content).toMatch(/<DatiFattureCollegate>\s*<IdDocumento>FT-2026-0001<\/IdDocumento>\s*<Data>2026-01-20<\/Data>/);
    expect(tag(written.content, 'Causale')).toEqual(['Reso di due pezzi difettosi']);
    // Nothing is due on a credit note.
    expect(written.content).not.toContain('<DatiPagamento>');
  });

  it('a reverse-charge line charges 0.00 with its Natura N6.3, and the group carries its reference', () => {
    const written = FATTURAPA.write(reverseCharge());
    expect(written.violations).toEqual([]);
    expect(tag(written.content, 'Natura')).toEqual(['N6.3', 'N6.3']);
    expect(tag(written.content, 'AliquotaIVA')).toEqual(['0.00', '0.00']);
    expect(tag(written.content, 'Imposta')).toEqual(['0.00']);
    expect(tag(written.content, 'RiferimentoNormativo')).toEqual(['Inversione contabile - art. 17, comma 6, lett. a), DPR 633/1972']);
  });

  it('an exempt line (N4) and a taxed line each have their summary', () => {
    const written = FATTURAPA.write(exempt());
    expect(written.violations).toEqual([]);
    expect(tag(written.content, 'Natura')).toEqual(['N4', 'N4']);
    expect(tag(written.content, 'ImponibileImporto')).toEqual(['1000.00', '500.00']);
  });

  it('a foreign customer is XXXXXXX, identified by its own VAT number', () => {
    const written = FATTURAPA.write(foreign());
    expect(written.violations).toEqual([]);
    expect(tag(written.content, 'CodiceDestinatario')).toEqual(['XXXXXXX']);
    expect(written.content).toMatch(/<CessionarioCommittente>\s*<DatiAnagrafici>\s*<IdFiscaleIVA>\s*<IdPaese>DE<\/IdPaese>\s*<IdCodice>999999999<\/IdCodice>/);
    expect(tag(written.content, 'Natura')).toEqual(['N2.1', 'N2.1']);
    // A German region is not an Italian province.
    expect(tag(written.content, 'Provincia')).toEqual(['MI']);
  });

  it('a public administration, by its six-character Codice Ufficio, is FPA12 and signed by the host', () => {
    const written = FATTURAPA.write(publicAdministration());
    expect(written.violations).toEqual([]);
    expect(written).toMatchObject({ formato: 'FPA12', requiresSignature: true });
    expect(written.content).toContain('versione="FPA12"');
    expect(tag(written.content, 'FormatoTrasmissione')).toEqual(['FPA12']);
  });

  it('derives five characters of [0-9A-Z] from the number when no progressive is given', () => {
    const written = FATTURAPA.write(b2b({ progressive: null }));
    expect(progressiveOf('FT-2026-0001')).toMatch(/^[0-9A-Z]{5}$/);
    expect(written.filename).toBe(`IT12345678903_${progressiveOf('FT-2026-0001')}.xml`);
    expect(progressiveOf('FT-2026-0001')).not.toBe(progressiveOf('FT-2027-0001'));
    expect(written.violations).toEqual([]);
  });

  it('an intermediary that transmits names itself in IdTrasmittente and in the file name', () => {
    const written = FATTURAPA.write(b2b({ transmitter: { country: 'IT', code: 'RSSMRA80A01F205X' } }));
    expect(written.filename).toBe('ITRSSMRA80A01F205X_00001.xml');
    expect(written.violations).toEqual([]);
  });

  it('escapes what XML would read as markup', () => {
    const input = b2b();
    const written = FATTURAPA.write({ ...input, header: { ...input.header, buyer_name: 'Rossi & Figli <Srl>' } });
    expect(written.content).toContain('<Denominazione>Rossi &amp; Figli &lt;Srl&gt;</Denominazione>');
  });
});

describe('what makes the file absurd is thrown', () => {
  it.each([
    ['a purchase', { doc_type: 'purchase_invoice' }, /not a sale invoice/],
    ['a document never numbered', { number: null }, /without a number/],
    ['a document without a date', { document_date: null }, /no date/],
    ['a document without a currency', { currency_code: null }, /no currency/],
  ])('%s', (_name, header, message) => {
    const input = b2b();
    expect(() => FATTURAPA.write({ ...input, header: { ...input.header, ...header } })).toThrow(FatturaPAError);
    expect(() => FATTURAPA.write({ ...input, header: { ...input.header, ...header } })).toThrow(message);
  });

  it('a document with no line to invoice', () => {
    expect(() => FATTURAPA.write(b2b({ lines: [{ line_type: 'section', item_name: 'Merci' }] }))).toThrow(/no line/);
  });
});
