import { describe, expect, it } from 'vitest';
import { FATTURAPA, type FatturaPAInput, type Row } from '../src/index.js';
import { b2b, exempt, foreign, reverseCharge } from './fixtures.js';

/**
 * One test per check that breaks: the SdI's error code from its Elenco dei
 * controlli, version 2.1, or 00200 — "file non conforme al formato" — for
 * what the schema itself refuses.
 */

const codes = (input: FatturaPAInput): string[] => FATTURAPA.write(input).violations.map((each) => each.code);
const withHeader = (input: FatturaPAInput, header: Row): FatturaPAInput => ({ ...input, header: { ...input.header, ...header } });
const withLine = (input: FatturaPAInput, line: Row, at = input.lines.length - 1): FatturaPAInput => ({
  ...input,
  lines: input.lines.map((each, index) => (index === at ? { ...each, ...line } : each)),
});
const withTax = (input: FatturaPAInput, tax: Row, at = 0): FatturaPAInput => ({
  ...input,
  taxes: input.taxes.map((each, index) => (index === at ? { ...each, ...tax } : each)),
});

describe('the Natura of a line and of a group', () => {
  it('00400: a line at 0.00 names no Natura', () => {
    const input = reverseCharge();
    expect(codes({ ...input, taxes: [{ ...(input.taxes[0] as Row), tax_id: 'another' }] })).toContain('00400');
  });

  it('00401: a line that charges VAT names a Natura', () => {
    expect(codes(withLine(b2b(), { fatturapa_natura: 'N4' }))).toContain('00401');
  });

  it('00429: a group at 0.00 names no Natura', () => {
    expect(codes(withTax(reverseCharge(), { fatturapa_natura: null }))).toContain('00429');
  });

  it('00430: a group that charges VAT names a Natura', () => {
    expect(codes(withTax(b2b(), { fatturapa_natura: 'N4' }))).toContain('00430');
  });

  it('00445: a generic N6 is refused since 2021', () => {
    expect(codes(withTax(reverseCharge(), { fatturapa_natura: 'N6' }))).toContain('00445');
  });

  it('00200: a Natura the schema does not list', () => {
    expect(codes(withTax(reverseCharge(), { fatturapa_natura: 'N9' }))).toContain('00200');
  });

  it('00443: a line at a rate no group carries', () => {
    expect(codes(withLine(b2b(), { vat_rate: '10.0000' }))).toContain('00443');
  });

  it('00444: a line with a Natura no group carries', () => {
    expect(codes(withLine(foreign(), { fatturapa_natura: 'N3.2' }))).toContain('00444');
  });

  it('00419: a rate and a Natura each carried by a group, never together', () => {
    // Groups at 0.00 with N4 and at 22.00 with none: a line at 0.00 with no
    // Natura finds its rate in one and its (absent) Natura in the other.
    const input = exempt();
    const odd: Row = { sequence: 3, line_type: 'product', item_name: 'Spedizione', quantity: '1.0000', unit_price: '0.5000', amount_untaxed: '0.50', vat_rate: '0.0000', tax_id: 'none' };
    expect(codes({ ...input, lines: [...input.lines, odd] })).toEqual(['00400', '00419']);
  });
});

describe('the arithmetic the SdI checks', () => {
  it('00421: Imposta is not the rate of the base', () => {
    expect(codes(withTax(b2b(), { tax_charged: '2199.98' }))).toContain('00421');
  });

  it('00421 accepts nothing under a cent of difference, and a correct rounding passes', () => {
    const input = withTax(withLine(b2b(), { unit_price: '1000.1100', amount_untaxed: '10001.10' }), { base_amount: '10001.10', tax_charged: '2200.24' });
    expect(codes(input)).toEqual([]);
  });

  it('00422: the bases of a rate are not the totals of its lines', () => {
    expect(codes(withTax(b2b(), { base_amount: '9998.00', tax_charged: '2199.56' }))).toContain('00422');
  });

  it('00422 tolerates less than one euro', () => {
    expect(codes(withTax(b2b(), { base_amount: '9999.50', tax_charged: '2199.89' }))).not.toContain('00422');
  });

  it('00423: PrezzoTotale is not the price times the quantity', () => {
    expect(codes(withLine(b2b(), { unit_price: '999.0000' }))).toContain('00423');
  });

  it('00423 reads a discount by percentage', () => {
    const input = withTax(withLine(b2b(), { discount_percent: '15', amount_untaxed: '8500.00' }), { base_amount: '8500.00', tax_charged: '1870.00' });
    const written = FATTURAPA.write({ ...input, header: { ...input.header, amount_total: '10370.00', amount_residual: '10370.00' } });
    expect(written.violations).toEqual([]);
    expect(written.content).toMatch(/<ScontoMaggiorazione>\s*<Tipo>SC<\/Tipo>\s*<Percentuale>15.00<\/Percentuale>/);
  });

  it('a price keyed with its tax in it has no net PrezzoUnitario', () => {
    expect(FATTURAPA.write(withLine(b2b(), { unit_price_includes_tax: true })).violations).toEqual([
      expect.objectContaining({ code: '00423', line: '1', message: expect.stringContaining('net of VAT') }),
    ]);
  });

  it('00200: an amount with more than two decimals', () => {
    expect(codes(withTax(b2b(), { base_amount: '10000.001' }))).toContain('00200');
  });
});

describe('the parties and the transmission', () => {
  it('00417: a customer with neither a VAT number nor a Codice Fiscale', () => {
    expect(codes(withHeader(b2b(), { buyer_vat_number: null }))).toContain('00417');
  });

  it('00476: neither party identified in Italy', () => {
    expect(codes(withHeader(foreign(), { seller_vat_number: 'FR00999999999' }))).toContain('00476');
  });

  it('00306: a Codice Fiscale of the customer that is not 11 to 16 letters and digits', () => {
    expect(codes({ ...b2b(), buyer: { destinationCode: 'ABC1234', fiscalCode: 'ABC' } })).toContain('00306');
  });

  it('00302: a Codice Fiscale of the company that is not 11 to 16 letters and digits', () => {
    expect(codes({ ...b2b(), seller: { fiscalCode: '123' } })).toContain('00302');
  });

  it('00311: a Codice Destinatario that is neither six nor seven letters and digits', () => {
    expect(codes({ ...b2b(), buyer: { destinationCode: 'ABC12' } })).toContain('00311');
  });

  it('00425: a number without a digit', () => {
    expect(codes(withHeader(b2b(), { number: 'FT-UNO' }))).toContain('00425');
  });

  it('00001: a progressive the file name does not accept', () => {
    expect(codes(b2b({ progressive: '2026-01' }))).toContain('00001');
  });

  it('00300: an Italian transmitter whose identifier is not 11 to 16 characters', () => {
    expect(codes(b2b({ transmitter: { country: 'IT', code: '123' } }))).toContain('00300');
  });

  it('IdTrasmittente: a company without a Codice Fiscale, and no intermediary', () => {
    expect(FATTURAPA.write({ ...b2b(), seller: {} }).violations).toEqual([expect.objectContaining({ code: '00200', message: expect.stringContaining('IdTrasmittente') })]);
  });

  it('IdFiscaleIVA: a company without a VAT number', () => {
    expect(FATTURAPA.write(withHeader(b2b(), { seller_vat_number: null })).violations).toEqual([
      expect.objectContaining({ code: '00200', message: expect.stringContaining('IdFiscaleIVA') }),
    ]);
  });

  it('RegimeFiscale: neither the company nor its taxes say it', () => {
    expect(FATTURAPA.write(withTax(b2b(), { fatturapa_regime_fiscale: null })).violations).toEqual([
      expect.objectContaining({ code: '00200', message: expect.stringContaining('RegimeFiscale') }),
    ]);
  });

  it('RegimeFiscale: a code the schema does not list', () => {
    expect(FATTURAPA.write({ ...b2b(), seller: { fiscalCode: '12345678903', regime: 'RF03' } }).violations).toEqual([
      expect.objectContaining({ code: '00200', message: expect.stringContaining('RF03') }),
    ]);
  });

  it('RegimeFiscale: taxes that name two', () => {
    const input = exempt();
    expect(FATTURAPA.write(withTax(input, { fatturapa_regime_fiscale: 'RF19' }, 1)).violations).toEqual([
      expect.objectContaining({ code: '00200', message: expect.stringContaining('several RegimeFiscale') }),
    ]);
  });

  it('Sede: an address without a postal code, and a postal code of another shape', () => {
    expect(FATTURAPA.write(withHeader(b2b(), { buyer_postal_code: null })).violations.map((each) => each.message)).toEqual([expect.stringContaining('CAP')]);
    expect(FATTURAPA.write(withHeader(foreign(), { buyer_postal_code: 'EC1A 1BB' })).violations.map((each) => each.message)).toEqual([expect.stringContaining('five digits')]);
  });

  it('Denominazione: a customer without a name', () => {
    expect(FATTURAPA.write(withHeader(b2b(), { buyer_name: null })).violations.map((each) => each.message)).toEqual([expect.stringContaining('Denominazione')]);
  });
});

describe('the texts the schema accepts', () => {
  it('a character outside Latin-1', () => {
    expect(FATTURAPA.write(withHeader(b2b(), { buyer_name: 'Ferramenta “Lombarda”' })).violations).toEqual([
      expect.objectContaining({ code: '00200', message: expect.stringContaining('Latin-1') }),
    ]);
  });

  it('a name longer than the 80 characters of Denominazione', () => {
    expect(codes(withHeader(b2b(), { buyer_name: 'A'.repeat(81) }))).toEqual(['00200']);
  });

  it('a number longer than the 20 characters of Numero', () => {
    expect(codes(withHeader(b2b(), { number: `FT-${'1'.repeat(20)}` }))).toEqual(['00200']);
  });

  it('a long note is cut into pieces of 200 characters, which the schema accepts', () => {
    const written = FATTURAPA.write(withHeader(b2b(), { note: 'x'.repeat(450) }));
    expect(written.violations).toEqual([]);
    expect([...written.content.matchAll(/<Causale>([^<]*)<\/Causale>/g)].map((m) => (m[1] as string).length)).toEqual([200, 200, 50]);
  });
});
