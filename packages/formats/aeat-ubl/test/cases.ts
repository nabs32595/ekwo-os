/**
 * The documents the tests write. Every party, number, address and account is
 * fictitious: the NIFs are zeros behind the letter of a company, and the IBAN
 * is the example of the ISO 13616 registry for Spain.
 */

import type { AeatUblInput, AeatUblOptions } from '../src/index.js';

export interface Case {
  name: string;
  input: AeatUblInput;
  options?: AeatUblOptions;
}

const parties = {
  seller_name: 'Ejemplo Servicios S.L.',
  seller_vat_number: 'ESB00000000',
  seller_address_line1: 'Calle Mayor 1',
  seller_postal_code: '28001',
  seller_city: 'Madrid',
  seller_region: 'Madrid',
  seller_country: 'ES',
  seller_email: 'facturas@ejemplo.invalid',
  buyer_name: 'Cliente Demostración S.A.',
  buyer_vat_number: 'ESA00000000',
  buyer_address_line1: 'Avenida de la Constitución 2',
  buyer_postal_code: '41001',
  buyer_city: 'Sevilla',
  buyer_region: 'Sevilla',
  buyer_country: 'ES',
} as const;

const payment = {
  payment_means_code: '30',
  payee_iban: 'ES91 2100 0418 4502 0005 1332',
  payment_terms: 'Transferencia a 30 días',
} as const;

export const invoice: Case = {
  name: 'invoice',
  input: {
    header: {
      doc_type: 'sale_invoice',
      number: 'A-2027-0001',
      document_date: '2027-11-02',
      due_date: '2027-12-02',
      currency_code: 'EUR',
      amount_untaxed: '230.00',
      amount_tax: '43.20',
      amount_total: '273.20',
      ...parties,
      ...payment,
    },
    lines: [
      { sequence: 1, item_name: 'Consultoría', quantity: '2', unit_code: 'HUR', unit_price: '100.00', amount_untaxed: '200.00', vat_category: 'S', vat_rate: '21', tax_code: 'ES-S-21' },
      { sequence: 2, item_name: 'Libro técnico', quantity: '1', unit_code: 'C62', unit_price: '30.00', amount_untaxed: '30.00', vat_category: 'S', vat_rate: '4', tax_code: 'ES-S-04' },
    ],
    taxes: [
      { tax_code: 'ES-S-21', vat_category: 'S', tax_rate: '21', base_amount: '200.00', tax_charged: '42.00' },
      { tax_code: 'ES-S-04', vat_category: 'S', tax_rate: '4', base_amount: '30.00', tax_charged: '1.20' },
    ],
  },
};

export const creditNote: Case = {
  name: 'credit-note',
  input: {
    header: {
      doc_type: 'sale_credit_note',
      number: 'R-2027-0001',
      document_date: '2027-11-20',
      currency_code: 'EUR',
      amount_untaxed: '100.00',
      amount_tax: '21.00',
      amount_total: '121.00',
      rectification_type: 'R1',
      ...parties,
    },
    lines: [
      { sequence: 1, item_name: 'Consultoría (devolución de una hora)', quantity: '1', unit_code: 'HUR', unit_price: '100.00', amount_untaxed: '100.00', vat_category: 'S', vat_rate: '21', tax_code: 'ES-S-21' },
    ],
    taxes: [{ tax_code: 'ES-S-21', vat_category: 'S', tax_rate: '21', base_amount: '100.00', tax_charged: '21.00' }],
  },
  options: { precedingInvoice: { number: 'A-2027-0001', issueDate: '2027-11-02' } },
};

export const exempt: Case = {
  name: 'exempt',
  input: {
    header: {
      doc_type: 'sale_invoice',
      number: 'A-2027-0002',
      document_date: '2027-11-03',
      due_date: '2027-12-03',
      currency_code: 'EUR',
      amount_untaxed: '500.00',
      amount_tax: '0.00',
      amount_total: '500.00',
      ...parties,
      ...payment,
    },
    lines: [
      { sequence: 1, item_name: 'Curso de formación profesional', quantity: '1', unit_code: 'C62', unit_price: '500.00', amount_untaxed: '500.00', vat_category: 'E', vat_rate: '0', tax_code: 'ES-S-EXE', tax_exemption_code: 'VATEX-EU-132' },
    ],
    taxes: [
      { tax_code: 'ES-S-EXE', vat_category: 'E', tax_rate: '0', base_amount: '500.00', tax_charged: '0.00', exemption_code: 'VATEX-EU-132', exemption_reason: 'Operación exenta por el artículo 20 de la Ley 37/1992.' },
    ],
  },
};

export const reverseCharge: Case = {
  name: 'reverse-charge',
  input: {
    header: {
      doc_type: 'sale_invoice',
      number: 'A-2027-0003',
      document_date: '2027-11-04',
      due_date: '2027-12-04',
      currency_code: 'EUR',
      amount_untaxed: '1000.00',
      amount_tax: '0.00',
      amount_total: '1000.00',
      ...parties,
      ...payment,
    },
    lines: [
      { sequence: 1, item_name: 'Ejecución de obra de urbanización', quantity: '1', unit_code: 'C62', unit_price: '1000.00', amount_untaxed: '1000.00', vat_category: 'AE', vat_rate: '0', tax_code: 'ES-S-ISP', tax_exemption_code: 'VATEX-EU-AE' },
    ],
    taxes: [
      { tax_code: 'ES-S-ISP', vat_category: 'AE', tax_rate: '0', base_amount: '1000.00', tax_charged: '0.00', exemption_code: 'VATEX-EU-AE', exemption_reason: 'Inversión del sujeto pasivo.' },
    ],
  },
};

/**
 * Under the equivalence surcharge (*recargo de equivalencia*), as the
 * business rules of annex I write it: the line in category N at the rate of
 * IVA, and two groups of category N on the same base — IVA at 21 %, the
 * surcharge at 5.2 % — whose taxes are both in the total of the invoice.
 */
export const surcharge: Case = {
  name: 'surcharge',
  input: {
    header: {
      doc_type: 'sale_invoice',
      number: 'A-2027-0004',
      document_date: '2027-11-05',
      due_date: '2027-12-05',
      currency_code: 'EUR',
      amount_untaxed: '100.00',
      amount_tax: '26.20',
      amount_total: '126.20',
      ...parties,
      ...payment,
    },
    lines: [
      { sequence: 1, item_name: 'Lote de menaje para reventa', quantity: '10', unit_code: 'C62', unit_price: '10.00', amount_untaxed: '100.00', vat_category: 'N', vat_rate: '21' },
    ],
    taxes: [
      { vat_category: 'N', tax_rate: '21', base_amount: '100.00', tax_charged: '21.00' },
      { vat_category: 'N', tax_rate: '5.2', base_amount: '100.00', tax_charged: '5.20' },
    ],
  },
};

export const CASES: readonly Case[] = [invoice, creditNote, exempt, reverseCharge, surcharge];
