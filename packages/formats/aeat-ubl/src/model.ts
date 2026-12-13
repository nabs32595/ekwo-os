/**
 * From three reads of the books to what the Spanish file will say.
 *
 * The model of EN 16931 is `@ekwo-ai/peppol-ubl`'s, built by it: which lines
 * are lines, how the taxes of the books become the VAT breakdown, which
 * figure goes in which business term. This file adds what annex I of Orden
 * HAC/1028/2026 adds and changes what it changes, and nothing else:
 *
 * - **A credit note is an invoice.** The public solution takes no UBL
 *   `CreditNote` (the AEAT's description of its validations, 3): a corrected
 *   invoice is an `Invoice` of type 384 (list L1) that corrects by difference
 *   (`I`, list L2.B), so its amounts are those of the books with the sign
 *   turned — the quantities, the net amounts, the bases, the taxes and the
 *   totals; a price is never negative. Why it corrects (`R1` to `R4`, list
 *   L2.A) is the row's to say.
 * - **A party is named by its NIF**, the identifier of the AEAT, under the
 *   tax scheme `LOC` with `schemeID="FC"` (BT-32), and the same NIF as its
 *   legal registration (BT-30, BR-ES-CO-10) — as the example file of the
 *   AEAT writes it. A party with no Spanish identifier keeps its VAT
 *   identifier (BT-31).
 * - **Every line carries its regime key** (BG-32 *clave de régimen*): the
 *   key of list L3A, L3B or L3C, qualified by the national tax.
 * - **No amount paid.** What the books say is paid is the state of the
 *   account, not a term of the invoice, and the public solution takes no
 *   paid amount but zero (SPFE-CORE-68): the amount due is the total.
 * - The copy indicator, the fiscal QR code, the type and the modality of a
 *   corrected invoice (BG-24), and the `IBAN` scheme of the payment account.
 */

import {
  type AdditionalDocumentModel,
  type Decimal,
  type DocumentModel,
  type LineModel,
  PeppolUblError,
  type PartyModel,
  type PartyTaxSchemeModel,
  buildModel,
} from '@ekwo-ai/peppol-ubl';
import { DOCUMENT_QUALIFIER, NATIONAL_TAXES, RECTIFICATION_BY_DIFFERENCE, RECTIFICATION_TYPES, REGIME_PROPERTY } from './codes.js';
import type { AeatHeaderRow, AeatLineRow, AeatTaxRow, AeatUblInput, AeatUblOptions } from './types.js';

export class AeatUblError extends Error {
  override name = 'AeatUblError';
}

/** What annex I asks of a line that the model of EN 16931 has no term for. */
export interface LineFacts {
  id: string;
  /** BT-ES-24, as written: `IVA`, `IGIC`, `IPSI`, or the code given where it is none of them. */
  nationalTax: string;
  /** The code the row gave for it, where it named one this package does not know. */
  unknownTax: string | null;
  /** BT-161 of the regime key. */
  regime: string;
}

export interface AeatModel {
  /** The document as it is written: an invoice, with the Spanish parts. */
  document: DocumentModel;
  /** The document is a corrected invoice: a credit note of the books. */
  corrective: boolean;
  /** BT-ES-27 as the row gave it, upper-cased, or null. */
  rectificationType: string | null;
  lines: LineFacts[];
  /** The identifier each party is written under, or null where the books hold none. */
  sellerId: string | null;
  buyerId: string | null;
  fiscalQr: AeatUblOptions['fiscalQr'] | null;
}

/** A value with something in it, or null. */
function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed;
}

const negate = (value: Decimal): Decimal => ({ units: -value.units, scale: value.scale });
const negateOrNull = (value: Decimal | null): Decimal | null => (value === null ? null : negate(value));

/**
 * The NIF of a party: its VAT identifier without the prefix of Spain, else,
 * for a party in Spain, its registration number. Null for a party the books
 * identify in no Spanish way.
 */
function nifOf(vat: string | null | undefined, registration: string | null | undefined, country: string | null | undefined): string | null {
  const vatId = text(vat)?.replace(/[\s.-]/g, '').toUpperCase() ?? null;
  if (vatId !== null && vatId.startsWith('ES')) return vatId.slice(2);
  if (text(country)?.toUpperCase() === 'ES') return text(registration)?.replace(/[\s.-]/g, '').toUpperCase() ?? null;
  return null;
}

/** The party as annex I writes it: by its NIF under `LOC`, where it has one. */
function spanishParty(party: PartyModel, nif: string | null): PartyModel {
  if (nif === null) return party;
  const scheme: PartyTaxSchemeModel = { companyId: nif, schemeId: 'FC', taxScheme: 'LOC' };
  return { ...party, taxSchemes: [scheme], legalId: nif, legalIdScheme: null };
}

function lineFacts(row: AeatLineRow, model: LineModel, taxes: readonly AeatTaxRow[]): LineFacts {
  const code = text(row.tax_code);
  const tax = code === null ? undefined : taxes.find((each) => text(each.tax_code) === code);
  const category = model.category;
  const given = text(row.aeat_tax) ?? text(tax?.aeat_tax);
  const taxCode = given ?? (category === 'L' ? '03' : category === 'M' ? '02' : '01');
  const nationalTax = NATIONAL_TAXES[taxCode];
  const regime = text(row.aeat_regime) ?? text(tax?.aeat_regime) ?? (category === 'G' ? '02' : '01');
  return { id: model.id, nationalTax: nationalTax ?? taxCode, unknownTax: nationalTax === undefined ? taxCode : null, regime };
}

function document(id: string, typeCode: string | null, description: string | null, uuid: string | null = null): AdditionalDocumentModel {
  return { id: `${DOCUMENT_QUALIFIER}${id}`, uuid, typeCode, description };
}

export function buildAeatModel(input: AeatUblInput, options: AeatUblOptions): AeatModel {
  let base: DocumentModel;
  try {
    base = buildModel(input, options.precedingInvoice === undefined ? {} : { precedingInvoice: options.precedingInvoice });
  } catch (error) {
    if (error instanceof PeppolUblError) throw new AeatUblError(error.message);
    throw error;
  }
  const header: AeatHeaderRow = input.header;
  const corrective = base.kind === 'CreditNote';
  const rectificationType = text(header.rectification_type)?.toUpperCase() ?? null;

  const rows = input.lines.filter((row) => (row.line_type ?? 'product') === 'product');
  const lines = base.lines.map((line, index) => lineFacts(rows[index] as AeatLineRow, line, input.taxes));

  const sellerId = nifOf(header.seller_vat_number, header.seller_registration_number, header.seller_country);
  const buyerId = nifOf(header.buyer_vat_number, header.buyer_registration_number, header.buyer_country);

  const additional: AdditionalDocumentModel[] = [];
  const qr = options.fiscalQr ?? null;
  if (qr !== null) additional.push(document('QR', null, qr.system, text(qr.url)));
  if (corrective) {
    const description = rectificationType === null ? undefined : RECTIFICATION_TYPES[rectificationType];
    if (description !== undefined) additional.push(document('RECT:TIPO', rectificationType, description));
    additional.push(document('RECT:MODALIDAD', RECTIFICATION_BY_DIFFERENCE.code, RECTIFICATION_BY_DIFFERENCE.description));
  }

  // The account of a credit transfer is named by its scheme, as the example file does.
  const ibanGiven = text(header.payee_account_identifier) === null ? text(header.payee_iban) !== null : text(header.payee_account_scheme) === 'iban';
  const payment = base.payment === null ? null : { ...base.payment, ...(ibanGiven && base.payment.iban !== null ? { accountScheme: 'IBAN' } : {}) };

  // What the books say is paid is the state of the account when the file is
  // written — a payment received, a credit note set against its invoice —
  // and not a term of the invoice: the public solution takes no paid amount
  // but zero (SPFE-CORE-68), so the file carries none, and the amount due is
  // the total (BR-CO-16).
  const turned: Partial<DocumentModel> = corrective
    ? {
        taxTotal: negate(base.taxTotal),
        subtotals: base.subtotals.map((each) => ({ ...each, base: negate(each.base), tax: negate(each.tax) })),
        lineTotal: negate(base.lineTotal),
        taxExclusive: negate(base.taxExclusive),
        taxInclusive: negate(base.taxInclusive),
        prepaid: null,
        payable: negate(base.taxInclusive),
      }
    : { prepaid: null, payable: base.taxInclusive };

  const documentModel: DocumentModel = {
    ...base,
    ...turned,
    kind: 'Invoice',
    typeCode: corrective ? '384' : '380',
    copyIndicator: options.copy === true,
    additionalDocuments: additional,
    seller: spanishParty(base.seller, sellerId),
    buyer: spanishParty(base.buyer, buyerId),
    payment,
    lines: base.lines.map((line, index) => {
      const facts = lines[index] as LineFacts;
      return {
        ...line,
        ...(corrective ? { quantity: negateOrNull(line.quantity), netAmount: negate(line.netAmount) } : {}),
        properties: [{ name: REGIME_PROPERTY, value: facts.regime, qualifier: facts.nationalTax }],
      };
    }),
  };

  return {
    document: documentModel,
    corrective,
    rectificationType,
    lines,
    sellerId,
    buyerId,
    fiscalQr: qr,
  };
}
