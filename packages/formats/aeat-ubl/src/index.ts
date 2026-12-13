/**
 * The Spanish B2B electronic invoice of the public e-invoicing solution of the
 * AEAT (*solución pública de facturación electrónica*, SPFE): the semantic
 * model EN 16931 in UBL, as annex I of Orden HAC/1028/2026 of 2 October
 * extends it.
 *
 * Give it a posted document as the books hold it — the header, the lines and
 * the VAT breakdown — and it writes the file, a name for it, and every
 * published rule the file breaks. Everything the Spanish file shares with
 * every other file of EN 16931 in UBL is `@ekwo-ai/peppol-ubl`'s: the model,
 * the order of the schema, the rules of the standard. What annex I adds or
 * restricts is here, and only that.
 *
 * The figures are the books' figures. Nothing is recomputed: where they do not
 * add up, the rule they break is named rather than the figure corrected.
 * Sending the file to the public solution — by web service, with an
 * electronic certificate — is another matter, and this package does not.
 * Sources are in the README. It reads no database and knows no accounting.
 */

import { type Specification, writeUbl } from '@ekwo-ai/peppol-ubl';
import { CUSTOMIZATION_ID, PROFILE_ID } from './codes.js';
import { AeatUblError, buildAeatModel } from './model.js';
import { checkAeat } from './rules.js';
import type { AeatUbl, AeatUblInput, AeatUblOptions } from './types.js';

export { AeatUblError } from './model.js';
export {
  CUSTOMIZATION_ID,
  INVOICE_TYPE_CODES,
  PROFILE_ID,
  RECTIFICATION_TYPES,
  REGIME_KEYS,
  SURCHARGE_RATES,
  VAT_CATEGORIES,
} from './codes.js';
export type {
  AeatHeaderRow,
  AeatLineRow,
  AeatTaxRow,
  AeatUbl,
  AeatUblInput,
  AeatUblOptions,
  FiscalQr,
  Violation,
} from './types.js';

/** What the file declares, and the rate of zero every group of the breakdown states (BR-ES-15). */
const SPECIFICATION: Specification = { customizationId: CUSTOMIZATION_ID, profileId: PROFILE_ID, rateOutsideScope: true };

/** A name for the file: the document's own number, with whatever a file system would object to replaced. */
function filenameOf(number: string, corrective: boolean): string {
  const safe = number.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return `${corrective ? 'corrected-invoice' : 'invoice'}-${safe === '' ? 'document' : safe}.xml`;
}

/**
 * Writes the document.
 *
 * Throws an {@link AeatUblError} for what would make the file absurd: a
 * document that is not a sale, that was never numbered, that has no currency
 * or no line, an amount or a date that is not one. Everything else comes back
 * as a violation, beside a file that says what it was given.
 */
export function generateAeatUbl(input: AeatUblInput, options: AeatUblOptions = {}): AeatUbl {
  if (!input || !input.header) throw new AeatUblError('no document was given');
  const model = buildAeatModel(input, options);
  return {
    file: writeUbl(model.document, SPECIFICATION),
    filename: filenameOf(model.document.number, model.corrective),
    violations: checkAeat(model),
  };
}
