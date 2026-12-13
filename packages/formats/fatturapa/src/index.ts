/**
 * Italy's FatturaPA: the XML file the Sistema di Interscambio (SdI) of the
 * Agenzia delle Entrate checks, then delivers or rejects, for an invoice or a
 * credit note between persons established in Italy — FPR12 to a private
 * party, FPA12 to a public administration.
 *
 * Give it a posted document as the books hold it — the header, the lines and
 * the taxes — with what the SdI asks and the header does not hold: the Codice
 * Fiscale of both parties, the Codice Destinatario or the PEC address of the
 * recipient, and the Natura of each tax that charges nothing and the
 * RegimeFiscale of the supplier, on the tax rows. It writes the file, its name
 * under the SdI's convention, and every check of the SdI's list the file
 * breaks, by the SdI's own error code.
 *
 * It signs nothing and transmits nothing: the signature (mandatory for a
 * public administration), the channel accredited with the SdI — SDICoop,
 * SDIFTP or PEC — and the receipts belong to the host. Sources are in the
 * README. It depends on nothing.
 */

import { writeFattura } from './fattura.js';
import type { FatturaPAFormat, FatturaPAInput, WrittenFattura } from './types.js';

export { FatturaPAError, NAMESPACE, progressiveOf } from './fattura.js';
export {
  DOCUMENT_TYPES,
  FOREIGN_RECIPIENT,
  GENERIC_NATURA,
  MODALITA_PAGAMENTO,
  NATURA,
  NO_CHANNEL,
  PAYMENT_MEANS,
  REGIME_FISCALE,
  TIPO_DOCUMENTO,
} from './codes.js';
export type {
  DocumentHeaderRow,
  DocumentLineRow,
  DocumentTaxRow,
  FatturaPAFormat,
  FatturaPAInput,
  FiscalId,
  Row,
  Violation,
  WrittenFattura,
} from './types.js';

/** What the file declares it follows. */
export const SPECIFICATION =
  'FatturaPA 1.2.4 (Schema_VFPR12_v1.2.4.xsd), Specifiche tecniche operative del formato v1.5 (20 November 2026), Elenco dei controlli v2.1';

/**
 * The FatturaPA format.
 *
 * `write` throws a {@link FatturaPAError} for what would make the file absurd
 * — a purchase, a document never numbered or dated, no line. Everything else
 * comes back as a violation, beside a file that says what it was given.
 */
export const FATTURAPA: FatturaPAFormat = {
  format: 'fatturapa',
  brick: '@ekwo-ai/fatturapa',
  syntax: 'FatturaPA XML 1.2',
  specification: SPECIFICATION,
  write(input: FatturaPAInput): WrittenFattura {
    return writeFattura(input);
  },
};
