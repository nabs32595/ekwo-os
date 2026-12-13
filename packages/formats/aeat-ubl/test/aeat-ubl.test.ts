import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AeatUblError, CUSTOMIZATION_ID, PROFILE_ID, generateAeatUbl, type AeatUblInput, type AeatUblOptions } from '../src/index.js';
import { CASES, type Case, creditNote, exempt, invoice, reverseCharge, surcharge } from './cases.js';

const golden = join(dirname(fileURLToPath(import.meta.url)), 'golden');

/** The codes of what a document breaks, in the order they are reported. */
const codes = (input: AeatUblInput, options?: AeatUblOptions): string[] =>
  generateAeatUbl(input, options).violations.map((each) => each.code);

/** A case with its header, lines or taxes changed. */
function changed(base: Case, change: { header?: Partial<AeatUblInput['header']>; lines?: AeatUblInput['lines']; taxes?: AeatUblInput['taxes'] }): AeatUblInput {
  return {
    header: { ...base.input.header, ...change.header },
    lines: change.lines ?? base.input.lines,
    taxes: change.taxes ?? base.input.taxes,
  };
}

describe('the golden files', () => {
  // UPDATE_GOLDEN=1 writes them; read the diff, it is the review.
  for (const each of CASES) {
    it(`${each.name} is written as it was, and breaks no rule`, () => {
      const { file, violations } = generateAeatUbl(each.input, each.options);
      const path = join(golden, `${each.name}.xml`);
      if (process.env['UPDATE_GOLDEN'] === '1') writeFileSync(path, file);
      expect(existsSync(path), `${path}: run once with UPDATE_GOLDEN=1, and read it`).toBe(true);
      expect(file).toBe(readFileSync(path, 'utf8'));
      expect(violations).toEqual([]);
    });
  }
});

describe('what the file declares', () => {
  it('is the extension of the public solution, in the identifiers of the AEAT', () => {
    const { file } = generateAeatUbl(invoice.input);
    expect(CUSTOMIZATION_ID).toBe('urn:cen.eu:en16931:2026#conformant#urn:aeat.es:spfe:1.0.0:extended');
    expect(file).toContain(`<cbc:CustomizationID>${CUSTOMIZATION_ID}</cbc:CustomizationID>`);
    expect(file).toContain(`<cbc:ProfileID>${PROFILE_ID}</cbc:ProfileID>`);
    expect(file).toContain('<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>');
    expect(file).toContain('<cbc:CopyIndicator>false</cbc:CopyIndicator>');
  });

  it('marks a faithful copy as one', () => {
    expect(generateAeatUbl(invoice.input, { copy: true }).file).toContain('<cbc:CopyIndicator>true</cbc:CopyIndicator>');
  });

  it('names each party by its NIF under LOC, and the same NIF as its registration', () => {
    const { file } = generateAeatUbl(invoice.input);
    expect(file).toContain('<cbc:CompanyID schemeID="FC">B00000000</cbc:CompanyID>');
    expect(file).toContain('<cbc:CompanyID>B00000000</cbc:CompanyID>');
    expect(file).toContain('<cbc:CompanyID schemeID="FC">A00000000</cbc:CompanyID>');
    expect(file).not.toContain('ESB00000000');
    expect(file).toMatch(/<cac:TaxScheme>\s*<cbc:ID>LOC<\/cbc:ID>/);
  });

  it('keeps the VAT identifier of a party with no Spanish one', () => {
    const { file } = generateAeatUbl(
      changed(invoice, { header: { buyer_vat_number: 'PT000000000', buyer_country: 'PT', buyer_region: null } }),
    );
    expect(file).toMatch(/<cbc:CompanyID>PT000000000<\/cbc:CompanyID>\s*<cac:TaxScheme>\s*<cbc:ID>VAT<\/cbc:ID>/);
  });

  it('gives every line its regime key, qualified by its national tax', () => {
    const { file } = generateAeatUbl(invoice.input);
    const property = /<cac:AdditionalItemProperty>\s*<cbc:Name>urn:aeat:names:specification:schema:lin:REGI<\/cbc:Name>\s*<cbc:Value>01<\/cbc:Value>\s*<cbc:ValueQualifier>IVA<\/cbc:ValueQualifier>/g;
    expect(file.match(property)).toHaveLength(2);
  });

  it('reads the regime key from the line, else from its tax, else from the category', () => {
    const line = invoice.input.lines[0]!;
    const onLine = generateAeatUbl(changed(invoice, { lines: [{ ...line, aeat_regime: '07' }] , taxes: [invoice.input.taxes[0]!] , header: { amount_untaxed: '200.00', amount_tax: '42.00', amount_total: '242.00' } }));
    expect(onLine.file).toContain('<cbc:Value>07</cbc:Value>');
    const onTax = generateAeatUbl(changed(invoice, { taxes: [{ ...invoice.input.taxes[0]!, aeat_regime: '11' }, invoice.input.taxes[1]!] }));
    expect(onTax.file.match(/<cbc:Value>11<\/cbc:Value>/g)).toHaveLength(1);
    const exported = generateAeatUbl(
      changed(invoice, {
        header: { amount_untaxed: '230.00', amount_tax: '0.00', amount_total: '230.00' },
        lines: invoice.input.lines.map((each) => ({ ...each, vat_category: 'G', vat_rate: '0', tax_code: 'ES-S-EXP', tax_exemption_code: 'VATEX-EU-G' })),
        taxes: [{ tax_code: 'ES-S-EXP', vat_category: 'G', tax_rate: '0', base_amount: '230.00', tax_charged: '0.00', exemption_code: 'VATEX-EU-G' }],
      }),
    );
    expect(exported.file.match(/<cbc:Value>02<\/cbc:Value>/g)).toHaveLength(2);
    expect(exported.violations).toEqual([]);
  });

  it('names the account of a transfer as an IBAN', () => {
    expect(generateAeatUbl(invoice.input).file).toContain('<cbc:ID schemeID="IBAN">ES9121000418450200051332</cbc:ID>');
  });

  it('carries the fiscal QR code it is given', () => {
    const url = 'https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=B00000000&numserie=A-2027-0001&fecha=02-11-2027&importe=273.20';
    const { file, violations } = generateAeatUbl(invoice.input, { fiscalQr: { url, system: 'VERIFACTU' } });
    expect(file).toMatch(
      /<cac:AdditionalDocumentReference>\s*<cbc:ID>urn:aeat:names:specification:schema:QR<\/cbc:ID>\s*<cbc:UUID>https:\/\/prewww2\.aeat\.es\/wlpl\/TIKE-CONT\/ValidarQR\?nif=B00000000&amp;numserie=A-2027-0001&amp;fecha=02-11-2027&amp;importe=273\.20<\/cbc:UUID>\s*<cbc:DocumentDescription>VERIFACTU<\/cbc:DocumentDescription>/,
    );
    expect(violations).toEqual([]);
  });

  it('states the rate of zero of every group of the breakdown, outside the scope of VAT too (BR-ES-15)', () => {
    const { file, violations } = generateAeatUbl(
      changed(exempt, {
        lines: [{ ...exempt.input.lines[0]!, vat_category: 'O', tax_code: 'ES-S-NS', tax_exemption_code: 'VATEX-EU-O' }],
        taxes: [{ tax_code: 'ES-S-NS', vat_category: 'O', tax_rate: '0', base_amount: '500.00', tax_charged: '0.00', exemption_code: 'VATEX-EU-O', exemption_reason: 'No sujeta.' }],
      }),
    );
    expect(file).toMatch(/<cbc:ID>O<\/cbc:ID>\s*<cbc:Percent>0<\/cbc:Percent>\s*<cbc:TaxExemptionReasonCode>VATEX-EU-O/);
    expect(violations).toEqual([]);
  });
});

describe('a credit note', () => {
  it('is an invoice of type 384, corrected by difference, its amounts with the sign turned and its prices not', () => {
    const { file, filename } = generateAeatUbl(creditNote.input, creditNote.options);
    expect(file).toMatch(/^<\?xml[^>]*>\n<Invoice /);
    expect(file).not.toContain('CreditNote');
    expect(file).toContain('<cbc:InvoiceTypeCode>384</cbc:InvoiceTypeCode>');
    expect(file).toContain('<cbc:InvoicedQuantity unitCode="HUR">-1</cbc:InvoicedQuantity>');
    expect(file).toContain('<cbc:LineExtensionAmount currencyID="EUR">-100.00</cbc:LineExtensionAmount>');
    expect(file).toContain('<cbc:TaxAmount currencyID="EUR">-21.00</cbc:TaxAmount>');
    expect(file).toContain('<cbc:PayableAmount currencyID="EUR">-121.00</cbc:PayableAmount>');
    expect(file).toContain('<cbc:PriceAmount currencyID="EUR">100</cbc:PriceAmount>');
    expect(file).toMatch(/<cbc:ID>urn:aeat:names:specification:schema:RECT:TIPO<\/cbc:ID>\s*<cbc:DocumentTypeCode>R1<\/cbc:DocumentTypeCode>/);
    expect(file).toMatch(/<cbc:ID>urn:aeat:names:specification:schema:RECT:MODALIDAD<\/cbc:ID>\s*<cbc:DocumentTypeCode>I<\/cbc:DocumentTypeCode>/);
    expect(file).toMatch(/<cac:BillingReference>\s*<cac:InvoiceDocumentReference>\s*<cbc:ID>A-2027-0001<\/cbc:ID>\s*<cbc:IssueDate>2027-11-02<\/cbc:IssueDate>/);
    expect(filename).toBe('corrected-invoice-R-2027-0001.xml');
  });

  it('takes the rates of IVA of the periods a correction may reach back to', () => {
    const line = { ...creditNote.input.lines[0]!, vat_rate: '5' };
    const input = changed(creditNote, {
      header: { amount_tax: '5.00', amount_total: '105.00' },
      lines: [line],
      taxes: [{ vat_category: 'S', tax_rate: '5', base_amount: '100.00', tax_charged: '5.00' }],
    });
    expect(codes(input, creditNote.options)).toEqual([]);
    expect(codes(changed(invoice, { lines: [{ ...invoice.input.lines[0]!, vat_rate: '5' }, invoice.input.lines[1]!] }))).toContain('BR-ES-S-1');
  });
});

describe('what is refused outright', () => {
  it('is what would not be an invoice at all, with an error of its own', () => {
    expect(() => generateAeatUbl(changed(invoice, { header: { doc_type: 'purchase_invoice' } }))).toThrow(AeatUblError);
    expect(() => generateAeatUbl(changed(invoice, { header: { number: null } }))).toThrow(/never issued/);
    expect(() => generateAeatUbl(changed(invoice, { lines: [] }))).toThrow(/no line/);
  });
});

describe('every published rule, broken alone', () => {
  const only = (input: AeatUblInput, code: string, options?: AeatUblOptions) => expect(codes(input, options)).toEqual([code]);

  it('BR-ES-CO-1: no invoice of the public solution is older than the order', () => {
    only(changed(invoice, { header: { document_date: '2026-10-05' } }), 'BR-ES-CO-1');
    expect(codes(changed(invoice, { header: { document_date: '2026-10-06' } }))).toEqual([]);
  });

  it('SPFE-CORE-31: an invoice in another currency accounts its VAT in euros, which this file does not', () => {
    const input = changed(invoice, { header: { currency_code: 'USD' } });
    expect(codes(input)).toEqual(['SPFE-CORE-31']);
  });

  it('SPFE-CORE-37: two lines do not share a number', () => {
    only(changed(invoice, { lines: invoice.input.lines.map((each) => ({ ...each, sequence: 1 })) }), 'SPFE-CORE-37');
  });

  it('SPFE-CORE-01 and SPFE-CORE-03: each party is identified', () => {
    expect(codes(changed(invoice, { header: { seller_vat_number: null } }))).toContain('SPFE-CORE-01');
    expect(codes(changed(invoice, { header: { buyer_vat_number: null } }))).toContain('SPFE-CORE-03');
  });

  it('BR-ES-8 and BR-ES-10: an address has its street', () => {
    only(changed(invoice, { header: { seller_address_line1: null } }), 'BR-ES-8');
    only(changed(invoice, { header: { buyer_address_line1: null } }), 'BR-ES-10');
  });

  it('BR-ES-9 and BR-ES-11: an address in Spain has its town, postal code and province', () => {
    only(changed(invoice, { header: { seller_region: null } }), 'BR-ES-9');
    only(changed(invoice, { header: { buyer_postal_code: null } }), 'BR-ES-11');
    // Outside Spain, the province is not asked for.
    expect(codes(changed(invoice, { header: { buyer_vat_number: 'PT000000000', buyer_country: 'PT', buyer_region: null } }))).toEqual([]);
  });

  it('BR-ES-CO-2: the operations are not after the invoice, but for a deferred VAT', () => {
    only(changed(invoice, { header: { tax_point_date: '2027-11-10' } }), 'BR-ES-CO-2');
  });

  it('BR-ES-IVA-CR-19: a deferred VAT (regime 14 or 15) dates its operations after the invoice', () => {
    const lines = invoice.input.lines.map((each) => ({ ...each, aeat_regime: '15' }));
    only(changed(invoice, { lines }), 'BR-ES-IVA-CR-19');
    expect(codes(changed(invoice, { lines, header: { tax_point_date: '2027-11-30' } }))).toEqual([]);
  });

  it('BR-ES-CO-6: the payment is not due before the operations', () => {
    only(changed(invoice, { header: { tax_point_date: '2027-11-01', due_date: '2027-10-30' } }), 'BR-ES-CO-6');
  });

  it('BR-ES-7 and BR-ES-CO-9: the invoice a credit note refers to has a date, and an earlier one', () => {
    only(creditNote.input, 'BR-ES-7', { precedingInvoice: { number: 'A-2027-0001' } });
    only(creditNote.input, 'BR-ES-CO-9', { precedingInvoice: { number: 'A-2027-0001', issueDate: '2027-11-21' } });
  });

  it('SPFE-CORE-68: what the books say is paid is not written, and the amount due is the total', () => {
    const { file, violations } = generateAeatUbl(changed(invoice, { header: { amount_paid: '73.20', amount_residual: '200.00' } }));
    expect(violations).toEqual([]);
    expect(file).not.toContain('PrepaidAmount');
    expect(file).toContain('<cbc:PayableAmount currencyID="EUR">273.20</cbc:PayableAmount>');
    const settled = generateAeatUbl(changed(creditNote, { header: { amount_paid: '121.00', amount_residual: '0.00' } }), creditNote.options);
    expect(settled.violations).toEqual([]);
    expect(settled.file).toContain('<cbc:PayableAmount currencyID="EUR">-121.00</cbc:PayableAmount>');
  });

  it('SPFE-CORE-18: a transfer names an account, and nothing else does', () => {
    expect(codes(changed(invoice, { header: { payee_iban: null } }))).toEqual(['BR-61', 'SPFE-CORE-18']);
    only(changed(invoice, { header: { payment_means_code: '10' } }), 'SPFE-CORE-18');
  });

  it('SPFE-CORE-51: a corrected invoice says why it corrects, R1 to R4', () => {
    only(changed(creditNote, { header: { rectification_type: null } }), 'SPFE-CORE-51', creditNote.options);
    only(changed(creditNote, { header: { rectification_type: 'R5' } }), 'SPFE-CORE-51', creditNote.options);
    expect(generateAeatUbl(changed(creditNote, { header: { rectification_type: null } }), creditNote.options).file).not.toContain('RECT:TIPO');
  });

  it('SPFE-LIST-10 and SPFE-LIST-09: a category is one of list L4, which has no K', () => {
    const input = changed(reverseCharge, {
      lines: [{ ...reverseCharge.input.lines[0]!, vat_category: 'K', tax_exemption_code: 'VATEX-EU-IC' }],
      taxes: [{ ...reverseCharge.input.taxes[0]!, vat_category: 'K', exemption_code: 'VATEX-EU-IC' }],
    });
    // K is EN 16931's, so the standard also asks what it asks of an intra-community supply.
    expect(codes(input)).toEqual(expect.arrayContaining(['SPFE-LIST-10', 'SPFE-LIST-09']));
    expect(codes(input).filter((code) => code.startsWith('SPFE-') || code.startsWith('BR-ES-'))).toEqual(['SPFE-LIST-10', 'SPFE-LIST-09']);
  });

  it('SPFE-LIST-10: a national tax is IVA, IPSI or IGIC, and its regime key is on its list', () => {
    expect(codes(changed(invoice, { taxes: invoice.input.taxes.map((each) => ({ ...each, aeat_tax: '05' })) }))).toEqual(['SPFE-LIST-10', 'SPFE-LIST-10']);
    expect(codes(changed(invoice, { lines: invoice.input.lines.map((each) => ({ ...each, aeat_regime: '17' })) }))).toEqual(['SPFE-LIST-10', 'SPFE-LIST-10']);
  });

  it('BR-ES-IVA-CR-1 to 7: under IVA, a category takes the regime keys of table ES-4', () => {
    only(changed(invoice, { lines: [{ ...invoice.input.lines[0]!, aeat_regime: '02' }, invoice.input.lines[1]!] }), 'BR-ES-IVA-CR-1');
    only(changed(exempt, { lines: [{ ...exempt.input.lines[0]!, aeat_regime: '11' }] }), 'BR-ES-IVA-CR-3');
    only(changed(reverseCharge, { lines: [{ ...reverseCharge.input.lines[0]!, aeat_regime: '07' }] }), 'BR-ES-IVA-CR-4');
  });

  it('BR-ES-S-1: a line in category S is at 4, 10 or 21 %', () => {
    const lines = [{ ...invoice.input.lines[0]!, vat_rate: '20' }, invoice.input.lines[1]!];
    const taxes = [{ ...invoice.input.taxes[0]!, tax_rate: '20', tax_charged: '40.00' }, invoice.input.taxes[1]!];
    only(changed(invoice, { lines, taxes, header: { amount_tax: '41.20', amount_total: '271.20' } }), 'BR-ES-S-1');
  });

  it('BR-ES-3: the lease of business premises is at 21 %', () => {
    only(changed(invoice, { lines: [invoice.input.lines[0]!, { ...invoice.input.lines[1]!, aeat_regime: '11' }] }), 'BR-ES-3');
  });

  it('BR-ES-E-5 and BR-ES-E-1: an exempt group is at 0.0, for a reason that exempts', () => {
    expect(codes(changed(exempt, { taxes: [{ ...exempt.input.taxes[0]!, tax_rate: '4' }] }))).toContain('BR-ES-E-5');
    const reason = changed(exempt, {
      lines: [{ ...exempt.input.lines[0]!, tax_exemption_code: 'VATEX-EU-D' }],
      taxes: [{ ...exempt.input.taxes[0]!, exemption_code: 'VATEX-EU-D' }],
    });
    only(reason, 'BR-ES-E-1');
  });

  it('BR-ES-AE-1: a reverse-charged group is at 0.0', () => {
    expect(codes(changed(reverseCharge, { taxes: [{ ...reverseCharge.input.taxes[0]!, tax_rate: '21' }] }))).toContain('BR-ES-AE-1');
  });

  it('BR-ES-O-1: an operation not subject to IVA gives one of its four reasons', () => {
    const input = changed(exempt, {
      lines: [{ ...exempt.input.lines[0]!, vat_category: 'O', tax_exemption_code: 'VATEX-EU-132' }],
      taxes: [{ ...exempt.input.taxes[0]!, vat_category: 'O' }],
    });
    // VATEX-EU-132 belongs to category E, which the standard reports too.
    expect(codes(input)).toContain('BR-ES-O-1');
  });

  it('BR-ES-IVA-CR-17: an invoice under the equivalence surcharge has nothing else', () => {
    const input = changed(surcharge, {
      header: { amount_untaxed: '130.00', amount_tax: '27.40', amount_total: '157.40' },
      lines: [...surcharge.input.lines, invoice.input.lines[1]!],
      taxes: [...surcharge.input.taxes, invoice.input.taxes[1]!],
    });
    only(input, 'BR-ES-IVA-CR-17');
  });

  it('BR-ES-N-2: a line under the surcharge has a group of IVA and a group of the surcharge that goes with its rate', () => {
    const input = changed(surcharge, {
      header: { amount_tax: '21.00', amount_total: '121.00' },
      taxes: [surcharge.input.taxes[0]!],
    });
    only(input, 'BR-ES-N-2');
    const wrongRate = changed(surcharge, {
      header: { amount_tax: '22.40', amount_total: '122.40' },
      taxes: [surcharge.input.taxes[0]!, { vat_category: 'N', tax_rate: '1.4', base_amount: '100.00', tax_charged: '1.40' }],
    });
    only(wrongRate, 'BR-ES-N-2');
  });

  it('BR-ES-N-5: the two groups have the same base', () => {
    const input = changed(surcharge, {
      header: { amount_tax: '26.10', amount_total: '126.10' },
      taxes: [surcharge.input.taxes[0]!, { vat_category: 'N', tax_rate: '5.2', base_amount: '98.00', tax_charged: '5.10' }],
    });
    only(input, 'BR-ES-N-5');
  });

  it('BR-ES-N-3: a line in category N is at 0, 4, 10 or 21 %', () => {
    const input = changed(surcharge, {
      header: { amount_tax: '25.20', amount_total: '125.20' },
      lines: [{ ...surcharge.input.lines[0]!, vat_rate: '20' }],
      taxes: [{ vat_category: 'N', tax_rate: '20', base_amount: '100.00', tax_charged: '20.00' }, surcharge.input.taxes[1]!],
    });
    expect(codes(input)).toEqual(['BR-ES-N-3', 'BR-ES-N-2']);
  });

  it('keeps the rules of EN 16931 and leaves those of Peppol', () => {
    // No buyer reference and no electronic address: Peppol would refuse both, the public solution asks neither.
    expect(codes(invoice.input).some((code) => code.startsWith('PEPPOL-'))).toBe(false);
    expect(codes(changed(invoice, { header: { amount_total: '273.21' } }))).toEqual(['BR-CO-15']);
  });
});
