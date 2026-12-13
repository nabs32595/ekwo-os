/**
 * The shapes this package reads and returns.
 *
 * The three rows are those of `@ekwo-ai/peppol-ubl` — the columns of
 * `document_header`, `document_line_items` and `document_tax_summary` in
 * [Ekwo OS](https://github.com/Ekwo-ai/ekwo-os) — with the few columns the
 * Spanish annex asks for and EN 16931 has no term for. Each of them is
 * optional, read where it is given and never filled in where it is not:
 * what the books do not say is reported, not guessed.
 */

import type { DocumentHeaderRow, DocumentLineRow, DocumentTaxRow, IsoDate, Violation } from '@ekwo-ai/peppol-ubl';

export interface AeatHeaderRow extends DocumentHeaderRow {
  /**
   * BT-ES-27, list L2.A: why a corrected invoice corrects — `R1` (an error
   * founded in law and article 80 Uno, Dos and Seis of the LIVA), `R2`
   * (article 80.3), `R3` (article 80.4) or `R4` (the rest). The books do not
   * record which article a credit note is issued under, so the row carries it
   * or the file says it is missing.
   */
  rectification_type?: string | null;
}

export interface AeatLineRow extends DocumentLineRow {
  /** The tax the line was posted with, by its code, to find the row of the breakdown that speaks for it. */
  tax_code?: string | null;
  /**
   * BT-161 of the group *clave de régimen*, lists L3A, L3B and L3C. Read from
   * the line, else from the tax row of its tax code. Absent from both, `02`
   * (an export) for a line in category G, which is the only key that category
   * takes (BR-ES-IVA-CR-6), and `01` (the general regime) otherwise: a special
   * regime is a fact of the company the books do not record.
   */
  aeat_regime?: string | null;
  /**
   * BT-ES-24, the national tax the line is subject to, in the code the AEAT
   * uses for it elsewhere: `01` IVA, `02` IPSI, `03` IGIC. Read from the line,
   * else from its tax row; absent from both, IGIC for a line in category L,
   * IPSI for one in category M, IVA otherwise.
   */
  aeat_tax?: string | null;
}

export interface AeatTaxRow extends DocumentTaxRow {
  tax_code?: string | null;
  /** As on a line, for every line posted with this tax. */
  aeat_regime?: string | null;
  /** As on a line, for every line posted with this tax. */
  aeat_tax?: string | null;
}

/** A posted sales document, as three reads of the books. */
export interface AeatUblInput {
  header: AeatHeaderRow;
  lines: readonly AeatLineRow[];
  taxes: readonly AeatTaxRow[];
}

/** The fiscal QR code the invoice carries (BG-24 *QR fiscal*), as the invoicing system gave it. */
export interface FiscalQr {
  /** BT-ES-25: the URL the QR code encodes. */
  url: string;
  /** BT-123: the system the QR code belongs to. */
  system: 'VERIFACTU' | 'TICKETBAI';
}

export interface AeatUblOptions {
  /** BG-3: the invoice a credit note corrects. */
  precedingInvoice?: { number: string; issueDate?: IsoDate };
  /**
   * BT-ES-1: the file is the faithful copy (*copia fiel*) of an invoice issued
   * through another platform, which article 4 of the order has sent to the
   * public solution as it is issued. Left out, the file is the original.
   */
  copy?: boolean;
  /** BG-24 *QR fiscal*, where the invoice carries the QR code of VERI*FACTU or TicketBAI. */
  fiscalQr?: FiscalQr;
}

export type { Violation };

export interface AeatUbl {
  /** The XML, as text. */
  file: string;
  /** A name for it. The public solution imposes none. */
  filename: string;
  /** Every published rule the file breaks. Empty is the only state to send in. */
  violations: Violation[];
}
