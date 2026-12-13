import type { FatturaPAInput, Row } from '../src/index.js';

/**
 * An Italian company and its books, as the three views publish them.
 *
 * The customers are those of the golden year of the Italian pack
 * (`packs/it/golden/scenario.json`), and the taxes its codes, with the
 * attributes the pack's fiscalisation regime gives them (`fatturapa_natura`,
 * `fatturapa_regime_fiscale`). Every name, number, identifier and address is
 * fictional.
 */

export const COMPANY: Row = {
  seller_name: 'Officina Esempio',
  seller_legal_name: 'Officina Esempio S.r.l.',
  seller_vat_number: 'IT12345678903',
  seller_address_line1: 'Via dei Mille 1',
  seller_postal_code: '20121',
  seller_city: 'Milano',
  seller_region: 'MI',
  seller_country: 'IT',
};

export const SELLER = { fiscalCode: '12345678903' };

const CUSTOMER: Row = {
  buyer_name: 'Ferramenta Lombarda S.r.l.',
  buyer_vat_number: 'IT98765432109',
  buyer_address_line1: 'Corso Italia 10',
  buyer_postal_code: '24121',
  buyer_city: 'Bergamo',
  buyer_region: 'BG',
  buyer_country: 'IT',
};

const IVA_22: Row = {
  tax_id: 'tax-22',
  tax_code: 'IT-S-22',
  tax_rate: '22.0000',
  base_amount: '10000.00',
  tax_charged: '2200.00',
  exemption_reason: null,
  fatturapa_regime_fiscale: 'RF01',
};

const line = (overrides: Row = {}): Row => ({
  sequence: 1,
  line_type: 'product',
  item_name: 'Ferramenta',
  quantity: '10.0000',
  unit_code: 'C62',
  unit_price: '1000.0000',
  discount_percent: '0',
  unit_price_includes_tax: false,
  amount_untaxed: '10000.00',
  vat_rate: '22.0000',
  tax_id: 'tax-22',
  ...overrides,
});

/** V1 of the golden year: ten pieces of hardware at 1,000.00, VAT at 22 %, to an Italian company reached by its Codice Destinatario. */
export function b2b(overrides: Partial<FatturaPAInput> = {}): FatturaPAInput {
  return {
    header: {
      ...COMPANY,
      ...CUSTOMER,
      doc_type: 'sale_invoice',
      number: 'FT-2026-0001',
      document_date: '2026-01-20',
      due_date: '2026-02-19',
      currency_code: 'EUR',
      amount_untaxed: '10000.00',
      amount_tax: '2200.00',
      amount_total: '12200.00',
      amount_residual: '12200.00',
      payment_means_code: '58',
      payee_iban: 'IT00X0000000000000000000001',
    },
    lines: [{ sequence: 0, line_type: 'section', item_name: 'Merci' }, line()],
    taxes: [IVA_22],
    seller: SELLER,
    buyer: { destinationCode: 'ABC1234' },
    progressive: '00001',
    ...overrides,
  };
}

/** A sale to a private person: no VAT number, a Codice Fiscale, and no channel known to the SdI. */
export function b2c(overrides: Partial<FatturaPAInput> = {}): FatturaPAInput {
  return {
    header: {
      ...COMPANY,
      buyer_name: 'Giulia Esempio',
      buyer_address_line1: 'Via Roma 5',
      buyer_postal_code: '00184',
      buyer_city: 'Roma',
      buyer_region: 'RM',
      buyer_country: 'IT',
      doc_type: 'sale_invoice',
      number: 'FT-2026-0002',
      document_date: '2026-02-03',
      currency_code: 'EUR',
      amount_untaxed: '250.00',
      amount_tax: '55.00',
      amount_total: '305.00',
    },
    lines: [line({ item_name: 'Riparazione', quantity: '1.0000', unit_code: null, unit_price: '250.0000', amount_untaxed: '250.00' })],
    taxes: [{ ...IVA_22, base_amount: '250.00', tax_charged: '55.00' }],
    seller: SELLER,
    buyer: { fiscalCode: 'SMPGLI80A41H501X' },
    progressive: '00002',
    ...overrides,
  };
}

/** A credit note of two pieces on V1. */
export function creditNote(overrides: Partial<FatturaPAInput> = {}): FatturaPAInput {
  const invoice = b2b();
  return {
    ...invoice,
    header: {
      ...invoice.header,
      doc_type: 'sale_credit_note',
      number: 'NC-2026-0001',
      document_date: '2026-02-10',
      due_date: null,
      amount_untaxed: '2000.00',
      amount_tax: '440.00',
      amount_total: '2440.00',
      amount_residual: '2440.00',
      note: 'Reso di due pezzi difettosi',
    },
    lines: [line({ quantity: '2.0000', amount_untaxed: '2000.00' })],
    taxes: [{ ...IVA_22, base_amount: '2000.00', tax_charged: '440.00' }],
    preceding: { number: 'FT-2026-0001', issueDate: '2026-01-20' },
    progressive: '00003',
    ...overrides,
  };
}

/** A subcontract in the building sector: the customer self-assesses the VAT (inversione contabile, N6.3). */
export function reverseCharge(overrides: Partial<FatturaPAInput> = {}): FatturaPAInput {
  return {
    header: {
      ...COMPANY,
      buyer_name: 'Costruzioni Adige S.p.A.',
      buyer_vat_number: 'IT11223344556',
      buyer_address_line1: 'Via Adige 3',
      buyer_postal_code: '37121',
      buyer_city: 'Verona',
      buyer_region: 'VR',
      buyer_country: 'IT',
      doc_type: 'sale_invoice',
      number: 'FT-2026-0003',
      document_date: '2026-03-02',
      currency_code: 'EUR',
      amount_untaxed: '8000.00',
      amount_tax: '0.00',
      amount_total: '8000.00',
    },
    lines: [line({ item_name: 'Opere murarie in subappalto', quantity: '1.0000', unit_code: null, unit_price: '8000.0000', amount_untaxed: '8000.00', vat_rate: '0.0000', tax_id: 'tax-rc' })],
    taxes: [{
      tax_id: 'tax-rc',
      tax_code: 'IT-S-RC-EDIL',
      tax_rate: '0.0000',
      base_amount: '8000.00',
      tax_charged: '0.00',
      exemption_reason: 'Inversione contabile - art. 17, comma 6, lett. a), DPR 633/1972',
      fatturapa_natura: 'N6.3',
      fatturapa_regime_fiscale: 'RF01',
    }],
    seller: SELLER,
    buyer: { destinationCode: 'KRRH6B9' },
    progressive: '00004',
    ...overrides,
  };
}

/** A health service, exempt (N4), beside a taxed line on the same invoice. */
export function exempt(overrides: Partial<FatturaPAInput> = {}): FatturaPAInput {
  return {
    header: {
      ...COMPANY,
      buyer_name: 'Poliambulatorio San Zeno S.r.l.',
      buyer_vat_number: 'IT55667788990',
      buyer_address_line1: 'Piazza San Zeno 2',
      buyer_postal_code: '37123',
      buyer_city: 'Verona',
      buyer_region: 'VR',
      buyer_country: 'IT',
      doc_type: 'sale_invoice',
      number: 'FT-2026-0004',
      document_date: '2026-03-15',
      currency_code: 'EUR',
      amount_untaxed: '1500.00',
      amount_tax: '110.00',
      amount_total: '1610.00',
    },
    lines: [
      line({ item_name: 'Prestazione sanitaria', quantity: '1.0000', unit_code: null, unit_price: '1000.0000', amount_untaxed: '1000.00', vat_rate: '0.0000', tax_id: 'tax-exe' }),
      line({ sequence: 2, item_name: 'Materiale di consumo', quantity: '5.0000', unit_price: '100.0000', discount_percent: '0', amount_untaxed: '500.00', vat_rate: '22.0000', tax_id: 'tax-22' }),
    ],
    taxes: [
      {
        tax_id: 'tax-exe',
        tax_code: 'IT-S-EXE',
        tax_rate: '0.0000',
        base_amount: '1000.00',
        tax_charged: '0.00',
        exemption_reason: 'Operazione esente - art. 10, comma 1, n. 18, DPR 633/1972',
        fatturapa_natura: 'N4',
        fatturapa_regime_fiscale: 'RF01',
      },
      { ...IVA_22, base_amount: '500.00', tax_charged: '110.00' },
    ],
    seller: SELLER,
    buyer: { pec: 'fatture@sanzeno.example' },
    progressive: '00005',
    ...overrides,
  };
}

/** Services to a German company, not subject to Italian VAT (N2.1): a foreign recipient, XXXXXXX. */
export function foreign(overrides: Partial<FatturaPAInput> = {}): FatturaPAInput {
  return {
    header: {
      ...COMPANY,
      buyer_name: 'Studio Nordlicht GmbH',
      buyer_vat_number: 'DE999999999',
      buyer_address_line1: 'Lindenstrasse 4',
      buyer_postal_code: '10115',
      buyer_city: 'Berlin',
      buyer_region: 'BE',
      buyer_country: 'DE',
      doc_type: 'sale_invoice',
      number: 'FT-2026-0005',
      document_date: '2026-04-08',
      currency_code: 'EUR',
      amount_untaxed: '3000.00',
      amount_tax: '0.00',
      amount_total: '3000.00',
    },
    lines: [line({ item_name: 'Consulenza tecnica', quantity: '12.0000', unit_code: 'HUR', unit_price: '250.0000', amount_untaxed: '3000.00', vat_rate: '0.0000', tax_id: 'tax-ics' })],
    taxes: [{
      tax_id: 'tax-ics',
      tax_code: 'IT-S-ICS',
      tax_rate: '0.0000',
      base_amount: '3000.00',
      tax_charged: '0.00',
      exemption_reason: null,
      fatturapa_natura: 'N2.1',
      fatturapa_regime_fiscale: 'RF01',
    }],
    seller: SELLER,
    buyer: {},
    progressive: '00006',
    ...overrides,
  };
}

/** An invoice to the office of a public administration, by its six-character Codice Ufficio: FPA12. */
export function publicAdministration(overrides: Partial<FatturaPAInput> = {}): FatturaPAInput {
  const invoice = b2b();
  return {
    ...invoice,
    header: { ...invoice.header, buyer_name: 'Comune di Esempio', buyer_vat_number: null, number: 'FT-2026-0006' },
    buyer: { fiscalCode: '80012345678', destinationCode: 'UFE3TR' },
    progressive: '00007',
    ...overrides,
  };
}
