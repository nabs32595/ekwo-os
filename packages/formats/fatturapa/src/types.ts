/**
 * The shapes this package reads and returns.
 *
 * A FatturaPA file is written from one posted document as the books hold it:
 * one row of `document_header`, the rows of `document_line_items` and the rows
 * of `document_tax_summary` in [Ekwo OS](https://github.com/Ekwo-ai/ekwo-os),
 * plus what the books hold elsewhere and the SdI requires — the Codice Fiscale
 * of both parties, the Codice Destinatario or the PEC address the recipient is
 * reached at, the supplier's RegimeFiscale and the Natura of each tax that
 * charges nothing.
 *
 * The rows arrive as `Row`, a record of columns, because that is what a
 * database read returns. A row that carries more is accepted as it is, and
 * nothing is filled in for a column that is absent: what the file needs and
 * the row does not say is named in `violations`.
 */

/** A row as a database read returns it: columns by name. */
export type Row = Readonly<Record<string, unknown>>;

/**
 * The columns of `document_header` the file reads.
 *
 * `seller_*` is the company that keeps the books and issues the invoice,
 * the CedentePrestatore; `buyer_*` its customer, the CessionarioCommittente.
 */
export interface DocumentHeaderRow {
  /** `sale_invoice` (TD01) or `sale_credit_note` (TD04). Anything else is refused. */
  doc_type: string;
  /** 2.1.1.4 <Numero>. A document without one was never issued, and is refused. */
  number: string | null;
  /** 2.1.1.3 <Data>. */
  document_date: string | null;
  /** 2.1.1.2 <Divisa>. */
  currency_code: string | null;
  /** 2.1.1.9 <ImportoTotaleDocumento>. */
  amount_total?: unknown;
  /** 2.4.2.6 <ImportoPagamento>, before `amount_total`. */
  amount_residual?: unknown;
  /** 2.4.2.5 <DataScadenzaPagamento>. */
  due_date?: string | null;
  /** UNTDID 4461, written as 2.4.2.2 <ModalitaPagamento> where the list has a counterpart. */
  payment_means_code?: string | null;
  /** 2.4.2.13 <IBAN>. */
  payee_iban?: string | null;
  /** 2.4.2.16 <BIC>. */
  payee_bic?: string | null;
  /** 2.1.1.11 <Causale>, in pieces of 200 characters. */
  note?: string | null;
  /** 2.1.2.2 <IdDocumento> of DatiOrdineAcquisto. */
  order_reference?: string | null;
  /** 2.1.3.2 <IdDocumento> of DatiContratto. */
  contract_reference?: string | null;

  /** 1.2.1.3.1 <Denominazione>, before `seller_name`. */
  seller_legal_name?: string | null;
  seller_name?: string | null;
  /** 1.2.1.1 <IdFiscaleIVA>: the partita IVA, with or without its country prefix. */
  seller_vat_number?: string | null;
  seller_address_line1?: string | null;
  seller_address_line2?: string | null;
  seller_postal_code?: string | null;
  seller_city?: string | null;
  /** The two letters of an Italian province, written as <Provincia>; anything else is not written. */
  seller_region?: string | null;
  seller_country?: string | null;

  buyer_name?: string | null;
  buyer_vat_number?: string | null;
  buyer_address_line1?: string | null;
  buyer_address_line2?: string | null;
  buyer_postal_code?: string | null;
  buyer_city?: string | null;
  buyer_region?: string | null;
  buyer_country?: string | null;
}

/**
 * The columns of `document_line_items` the file reads, one <DettaglioLinee>
 * each. A line whose `line_type` is neither null nor `product` (a section, a
 * note) is not written.
 */
export interface DocumentLineRow {
  sequence?: number | string | null;
  line_type?: string | null;
  /** 2.2.1.4 <Descrizione>, with `item_description` after it. */
  item_name?: string | null;
  item_description?: string | null;
  quantity?: unknown;
  /** 2.2.1.6 <UnitaMisura>, as the books hold it. */
  unit_code?: string | null;
  /** 2.2.1.9 <PrezzoUnitario>, net of VAT. */
  unit_price?: unknown;
  /** 2.2.1.10 <ScontoMaggiorazione>, a discount (SC) by percentage. */
  discount_percent?: unknown;
  /** A price keyed with its tax in it has no net unit price in the books, and is reported. */
  unit_price_includes_tax?: boolean | null;
  /** 2.2.1.11 <PrezzoTotale>. */
  amount_untaxed?: unknown;
  /** 2.2.1.12 <AliquotaIVA>. */
  vat_rate?: unknown;
  /** The tax of the line, which finds its row of `document_tax_summary` and the Natura there. */
  tax_id?: string | null;
  /** 2.2.1.14 <Natura>, where the line names its own; otherwise its tax's. */
  fatturapa_natura?: string | null;
}

/** The columns of `document_tax_summary` the file reads, one <DatiRiepilogo> each. */
export interface DocumentTaxRow {
  tax_id?: string | null;
  tax_code?: string | null;
  /** 2.2.2.1 <AliquotaIVA>. */
  tax_rate?: unknown;
  /** 2.2.2.5 <ImponibileImporto>. */
  base_amount?: unknown;
  /** 2.2.2.6 <Imposta>: the tax the customer is charged, zero under the reverse charge. */
  tax_charged?: unknown;
  /** 2.2.2.8 <RiferimentoNormativo>, where it fits its 100 characters. */
  exemption_reason?: string | null;
  /** 2.2.2.2 <Natura>: what the pack gives a tax that charges nothing. */
  fatturapa_natura?: string | null;
  /** 1.2.1.8 <RegimeFiscale>: what the pack gives every tax of the regime it books. */
  fatturapa_regime_fiscale?: string | null;
}

/** An identification for tax purposes, 1.x.1.1 <IdFiscaleIVA> or 1.1.1 <IdTrasmittente>. */
export interface FiscalId {
  /** ISO 3166-1 alpha-2. */
  country: string;
  code: string;
}

export interface FatturaPAInput {
  header: Row;
  lines: readonly Row[];
  taxes: readonly Row[];
  /** What the books hold of the supplier beyond the header. */
  seller?: {
    /** 1.2.1.2 <CodiceFiscale>. */
    fiscalCode?: string | null;
    /** 1.2.1.8 <RegimeFiscale>, RF01 to RF21. Left out, it is read from the taxes. */
    regime?: string | null;
  };
  /** What the books hold of the customer beyond the header. */
  buyer?: {
    /** 1.4.1.2 <CodiceFiscale>: what identifies a private person, or an entity without a partita IVA. */
    fiscalCode?: string | null;
    /**
     * 1.1.4 <CodiceDestinatario>: seven characters for a recipient reached
     * through an accredited channel, six for the office of a public
     * administration (Codice Ufficio of the IPA), which makes the file FPA12.
     */
    destinationCode?: string | null;
    /** 1.1.6 <PECDestinatario>, written with the Codice Destinatario 0000000. */
    pec?: string | null;
  };
  /** The invoice a credit note credits, 2.1.6 <DatiFattureCollegate>. */
  preceding?: { number: string; issueDate?: string | null } | null;
  /** 1.1.1 <IdTrasmittente>. Left out, the supplier transmits: its country and its Codice Fiscale. */
  transmitter?: FiscalId | null;
  /**
   * The progressive of the file, at most five characters of [A-Za-z0-9]: its
   * name and 1.1.2 <ProgressivoInvio>. The transmitter keeps them unique.
   * Left out, five characters derived from the number of the document.
   */
  progressive?: string | null;
}

/** One rule the file breaks: the SdI's error code where its list has one. */
export interface Violation {
  code: string;
  message: string;
  /** The line it is on, by its <NumeroLinea>. */
  line?: string;
}

export interface WrittenFattura {
  content: string;
  /** IT + the transmitter's identifier + `_` + the progressive + `.xml`. */
  filename: string;
  mediaType: 'application/xml';
  /** FPR12 to a private party, FPA12 to a public administration. */
  formato: 'FPR12' | 'FPA12';
  tipoDocumento: string;
  /** A file to a public administration is signed before it is sent (FPA12); the host signs. */
  requiresSignature: boolean;
  violations: Violation[];
}

export interface FatturaPAFormat {
  format: 'fatturapa';
  brick: string;
  syntax: string;
  specification: string;
  write(input: FatturaPAInput): WrittenFattura;
}
