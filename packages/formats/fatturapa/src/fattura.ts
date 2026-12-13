/**
 * The FatturaPA file of one posted invoice or credit note, and the checks of
 * the SdI it breaks.
 *
 * The file follows the schema `Schema_VFPR12_v1.2.4.xsd` and the Specifiche
 * tecniche operative del formato, version 1.5 of 20 November 2026; the checks
 * are those of the Elenco dei controlli effettuati sul file fattura del
 * Sistema di Interscambio, version 2.1, that can be run on the file alone, by
 * their SdI error code. Where the SdI has no code for what is missing — a
 * mandatory element the books do not fill — the code is the element's.
 *
 * The figures are the books' figures. Nothing is recomputed: a price, a total,
 * a base and a tax are written as they were posted, and where they do not
 * agree in the way the SdI checks, the check is named.
 */

import { DOCUMENT_TYPES, FOREIGN_RECIPIENT, GENERIC_NATURA, NATURA, NO_CHANNEL, PAYMENT_MEANS, REGIME_FISCALE } from './codes.js';
import {
  type Decimal,
  abs,
  compare,
  formatDecimal,
  isZero,
  multiply,
  parseDecimal,
  roundXPath,
  significantScale,
  subtract,
  sum,
} from './decimal.js';
import type { FatturaPAInput, FiscalId, Row, Violation, WrittenFattura } from './types.js';
import { type Node, el, leaf, optional, serialise } from './xml.js';

/** What makes the file absurd rather than wrong: thrown, never reported. */
export class FatturaPAError extends Error {
  override name = 'FatturaPAError';
}

export const NAMESPACE = 'http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2';

const text = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  const out = String(value).trim();
  return out === '' ? null : out;
};

const ONE_CENT: Decimal = { units: 1n, scale: 2 };
const ONE_EURO: Decimal = { units: 1n, scale: 0 };

/** Characters of the two Unicode blocks the `String…LatinType` of the schema accept. */
const LATIN = /^[\u0000-ÿ]*$/;
/** Characters of the one block the plain `String…Type` accept. */
const BASIC_LATIN = /^[\u0000-\u007f]*$/;

/** Collects violations while the file is written. */
class Checks {
  readonly violations: Violation[] = [];

  add(code: string, message: string, line?: string): void {
    this.violations.push(line === undefined ? { code, message } : { code, message, line });
  }

  /**
   * A text of the schema: Latin-1 (or plain ASCII) and at most `max`
   * characters. Written as given; what the schema refuses is named.
   */
  text(value: string | null, field: string, max: number, latin = true, line?: string): string | null {
    if (value === null) return null;
    if (!(latin ? LATIN : BASIC_LATIN).test(value)) {
      this.add(
        '00200',
        `${field} holds a character the schema does not accept there (${latin ? 'Basic Latin and Latin-1 Supplement' : 'Basic Latin'} only): ${value}`,
        line,
      );
    }
    if (value.length > max) this.add('00200', `${field} is ${value.length} characters long, and the schema accepts ${max}.`, line);
    return value;
  }

  /** An amount of `Amount2DecimalType`: exactly two decimals. */
  amount2(value: unknown, field: string, line?: string): Decimal | null {
    const parsed = parseDecimal(text(value));
    if (parsed === null) {
      this.add('00200', `${field} is not an amount in the books: ${String(value)}.`, line);
      return null;
    }
    if (significantScale(parsed) > 2) this.add('00200', `${field} has more than two decimals: ${String(value)}.`, line);
    return parsed;
  }
}

const two = (value: Decimal): string => formatDecimal(value, 2);

/** A decimal of the schema's `Amount8DecimalType` or `QuantitaType`: two to eight decimals. */
function eight(value: Decimal, field: string, checks: Checks, line?: string): string {
  if (significantScale(value) > 8) checks.add('00200', `${field} has more than eight decimals: ${formatDecimal(value)}.`, line);
  return formatDecimal(value, 2);
}

/** A VAT number as the books keep it, prefixed or not, as the schema's IdPaese and IdCodice. */
function fiscalId(vat: string | null, country: string | null): FiscalId | null {
  if (vat === null) return null;
  const compact = vat.replace(/[\s.-]/g, '').toUpperCase();
  const prefixed = /^([A-Z]{2})(.+)$/.exec(compact);
  if (prefixed !== null) return { country: prefixed[1] as string, code: prefixed[2] as string };
  return country === null ? null : { country: country.toUpperCase(), code: compact };
}

interface Address {
  line: string | null;
  postalCode: string | null;
  city: string | null;
  province: string | null;
  country: string | null;
}

function addressOf(header: Row, side: 'seller' | 'buyer'): Address {
  const line1 = text(header[`${side}_address_line1`]);
  const line2 = text(header[`${side}_address_line2`]);
  const country = text(header[`${side}_country`])?.toUpperCase() ?? null;
  const region = text(header[`${side}_region`]);
  return {
    line: line1 === null ? line2 : line2 === null ? line1 : `${line1} ${line2}`,
    postalCode: text(header[`${side}_postal_code`]),
    city: text(header[`${side}_city`]),
    // <Provincia> is the two letters of an Italian province; a region of
    // another country, or a name, is not one.
    province: region !== null && /^[A-Z]{2}$/.test(region) && country === 'IT' ? region : null,
    country,
  };
}

function sede(name: string, address: Address, who: string, checks: Checks): Node {
  const field = (element: string): string => `${who} ${name}/${element}`;
  if (address.line === null) checks.add('00200', `${field('Indirizzo')} is mandatory, and the books hold no address for the ${who}.`);
  if (address.postalCode === null) checks.add('00200', `${field('CAP')} is mandatory, and the books hold no postal code for the ${who}.`);
  else if (!/^[0-9]{5}$/.test(address.postalCode)) {
    checks.add('00200', `${field('CAP')} is five digits in the schema, and the ${who}'s postal code is ${address.postalCode}.`);
  }
  if (address.city === null) checks.add('00200', `${field('Comune')} is mandatory, and the books hold no city for the ${who}.`);
  if (address.country === null) checks.add('00200', `${field('Nazione')} is mandatory, and the books hold no country for the ${who}.`);
  return el(name, [
    leaf('Indirizzo', checks.text(address.line, field('Indirizzo'), 60)),
    leaf('CAP', address.postalCode),
    leaf('Comune', checks.text(address.city, field('Comune'), 60)),
    optional('Provincia', address.province),
    leaf('Nazione', address.country),
  ]);
}

const idFiscale = (name: string, id: FiscalId): Node => el(name, [leaf('IdPaese', id.country), leaf('IdCodice', id.code)]);

/**
 * Five characters of [0-9A-Z] from the number of the document: FNV-1a over
 * its UTF-8 bytes, in base 36. The SdI asks only that two files of one
 * transmitter never share a name; a host that keeps its own counter passes it.
 */
export function progressiveOf(number: string): string {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(number)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash % 36 ** 5).toString(36).toUpperCase().padStart(5, '0');
}

interface LineModel {
  id: string;
  rate: Decimal | null;
  natura: string | null;
  total: Decimal | null;
}

interface SummaryModel {
  rate: Decimal | null;
  natura: string | null;
  base: Decimal | null;
  tax: Decimal | null;
}

export function writeFattura(input: FatturaPAInput): WrittenFattura {
  const { header } = input;
  const checks = new Checks();

  const docType = text(header['doc_type']);
  const tipoDocumento = docType === null ? undefined : DOCUMENT_TYPES[docType];
  if (tipoDocumento === undefined) {
    throw new FatturaPAError(`a ${docType ?? 'document'} is not a sale invoice or a sale credit note`);
  }
  const number = text(header['number']);
  if (number === null) throw new FatturaPAError('a document without a number was never issued');
  const issueDate = text(header['document_date']);
  if (issueDate === null) throw new FatturaPAError('the document has no date');
  const currency = text(header['currency_code']);
  if (currency === null) throw new FatturaPAError('the document has no currency');

  // ---- the parties -------------------------------------------------------
  const sellerAddress = addressOf(header, 'seller');
  const buyerAddress = addressOf(header, 'buyer');
  const sellerVat = fiscalId(text(header['seller_vat_number']), sellerAddress.country);
  const buyerVat = fiscalId(text(header['buyer_vat_number']), buyerAddress.country);
  const sellerFiscalCode = text(input.seller?.fiscalCode)?.toUpperCase() ?? null;
  const buyerFiscalCode = text(input.buyer?.fiscalCode)?.toUpperCase() ?? null;
  const sellerName = text(header['seller_legal_name']) ?? text(header['seller_name']);
  const buyerName = text(header['buyer_name']);

  if (sellerVat === null) {
    checks.add('00200', 'CedentePrestatore IdFiscaleIVA (1.2.1.1) is mandatory, and the books hold no VAT number for the company.');
  }
  if (sellerName === null) checks.add('00200', 'CedentePrestatore Denominazione (1.2.1.3.1) is mandatory, and the company has no name in the books.');
  if (buyerName === null) checks.add('00200', 'CessionarioCommittente Denominazione (1.4.1.3.1) is mandatory, and the customer has no name in the books.');
  if (buyerVat === null && buyerFiscalCode === null) {
    checks.add('00417', 'The customer has neither a VAT number (1.4.1.1 IdFiscaleIVA) nor a Codice Fiscale (1.4.1.2) in the books: one of the two is required.');
  }
  for (const [who, code] of [['CedentePrestatore', sellerFiscalCode], ['CessionarioCommittente', buyerFiscalCode]] as const) {
    if (code !== null && !/^[A-Z0-9]{11,16}$/.test(code)) {
      checks.add(who === 'CedentePrestatore' ? '00302' : '00306', `The Codice Fiscale of the ${who} is 11 to 16 letters and digits, and the books hold ${code}.`);
    }
  }
  // 00476: two parties neither of which is identified in Italy are not the SdI's business.
  if (sellerVat !== null && buyerVat !== null && sellerVat.country !== 'IT' && buyerVat.country !== 'IT') {
    checks.add('00476', `Neither the company (${sellerVat.country}) nor the customer (${buyerVat.country}) is identified for VAT in Italy.`);
  }

  // The regime: given, or the one every tax of the document carries.
  let regime = text(input.seller?.regime);
  if (regime === null) {
    const regimes = [...new Set(input.taxes.map((tax) => text(tax['fatturapa_regime_fiscale'])).filter((each): each is string => each !== null))];
    if (regimes.length === 1) regime = regimes[0] as string;
    else if (regimes.length > 1) {
      checks.add('00200', `The taxes of this document name several RegimeFiscale (1.2.1.8), ${regimes.join(', ')}, and a supplier has one.`);
    }
  }
  const named = regime !== null || input.taxes.some((tax) => text(tax['fatturapa_regime_fiscale']) !== null);
  if (!named) {
    checks.add('00200', 'CedentePrestatore RegimeFiscale (1.2.1.8) is mandatory, and neither the company nor its taxes say which regime it is in.');
  } else if (regime !== null && REGIME_FISCALE[regime] === undefined) {
    checks.add('00200', `${regime} is not a RegimeFiscale of the schema (RF01 to RF21).`);
  }

  // ---- transmission ------------------------------------------------------
  const destination = text(input.buyer?.destinationCode)?.toUpperCase() ?? null;
  const pec = text(input.buyer?.pec);
  const formato: 'FPR12' | 'FPA12' = destination !== null && destination.length === 6 ? 'FPA12' : 'FPR12';
  let codiceDestinatario: string;
  let pecDestinatario: string | null = null;
  if (destination !== null) {
    if (!/^[A-Z0-9]{6,7}$/.test(destination)) {
      checks.add('00311', `The Codice Destinatario (1.1.4) is six characters for a public administration and seven otherwise, letters and digits, and the books hold ${destination}.`);
    }
    codiceDestinatario = destination;
  } else if ((buyerVat?.country ?? buyerAddress.country) !== null && (buyerVat?.country ?? buyerAddress.country) !== 'IT') {
    codiceDestinatario = FOREIGN_RECIPIENT;
  } else {
    codiceDestinatario = NO_CHANNEL;
    pecDestinatario = pec;
  }

  const transmitter: FiscalId | null =
    input.transmitter ?? (sellerFiscalCode === null ? null : { country: sellerVat?.country ?? sellerAddress.country ?? 'IT', code: sellerFiscalCode });
  if (transmitter === null) {
    checks.add(
      '00200',
      "IdTrasmittente (1.1.1) is mandatory: the company transmits under its Codice Fiscale, and the books hold none — or the file names the intermediary that transmits it.",
    );
  } else if (transmitter.country === 'IT' && !/^[A-Z0-9]{11,16}$/.test(transmitter.code)) {
    checks.add('00300', `The transmitter's identifier (1.1.1.2) is 11 to 16 characters in Italy, and it is ${transmitter.code}.`);
  }
  const progressive = text(input.progressive) ?? progressiveOf(number);
  if (!/^[A-Za-z0-9]{1,5}$/.test(progressive)) {
    checks.add('00001', `The progressive of the file name is at most five characters of [a-z], [A-Z] and [0-9], and it is ${progressive}.`);
  }

  // ---- the lines ---------------------------------------------------------
  const taxById = new Map<string, Row>();
  for (const tax of input.taxes) {
    const id = text(tax['tax_id']);
    if (id !== null) taxById.set(id, tax);
  }
  const lines: LineModel[] = [];
  const lineNodes: Node[] = [];
  for (const row of input.lines) {
    const type = text(row['line_type']);
    if (type !== null && type !== 'product') continue;
    const id = String(lines.length + 1);
    const rate = parseDecimal(text(row['vat_rate']));
    const tax = taxById.get(text(row['tax_id']) ?? '');
    const natura = text(row['fatturapa_natura']) ?? text(tax?.['fatturapa_natura']);
    const quantity = parseDecimal(text(row['quantity']));
    const price = parseDecimal(text(row['unit_price']));
    const discount = parseDecimal(text(row['discount_percent']));
    const total = checks.amount2(row['amount_untaxed'], 'PrezzoTotale (2.2.1.11)', id);
    const name = text(row['item_name']);
    const description = text(row['item_description']);
    const descrizione = name === null ? description : description === null ? name : `${name} - ${description}`;

    if (descrizione === null) checks.add('00200', 'Descrizione (2.2.1.4) is mandatory, and the line has no name in the books.', id);
    if (rate === null) checks.add('00200', 'AliquotaIVA (2.2.1.12) is mandatory, and the line carries no rate.', id);
    if (row['unit_price_includes_tax'] === true) {
      checks.add(
        '00423',
        'The price of this line was keyed with its tax in it, and PrezzoUnitario (2.2.1.9) is the price net of VAT, which the books do not hold for it: working one out is a rounding the books have not made.',
        id,
      );
    }
    if (price === null) checks.add('00200', 'PrezzoUnitario (2.2.1.9) is mandatory, and the line has no price in the books.', id);
    lineChecks(id, rate, natura, checks);

    // 00423: PrezzoTotale = (PrezzoUnitario − discount) × Quantita, within a cent.
    if (price !== null && total !== null && row['unit_price_includes_tax'] !== true) {
      const net = discount === null || isZero(discount) ? price : subtract(price, divide100(multiply(price, discount)));
      const expected = multiply(net, quantity ?? ONE);
      if (compare(abs(subtract(expected, total)), ONE_CENT) >= 0) {
        checks.add(
          '00423',
          `PrezzoTotale (2.2.1.11) is ${two(total)}, and PrezzoUnitario × Quantita less the discount is ${formatDecimal(expected)}: the SdI accepts a difference under one cent.`,
          id,
        );
      }
    }

    lines.push({ id, rate, natura, total });
    lineNodes.push(
      el('DettaglioLinee', [
        leaf('NumeroLinea', id),
        leaf('Descrizione', checks.text(descrizione, 'Descrizione (2.2.1.4)', 1000, true, id)),
        quantity === null ? null : leaf('Quantita', eight(quantity, 'Quantita (2.2.1.5)', checks, id)),
        optional('UnitaMisura', checks.text(text(row['unit_code']), 'UnitaMisura (2.2.1.6)', 10, false, id)),
        leaf('PrezzoUnitario', price === null ? null : eight(price, 'PrezzoUnitario (2.2.1.9)', checks, id)),
        discount === null || isZero(discount) ? null : el('ScontoMaggiorazione', [leaf('Tipo', 'SC'), leaf('Percentuale', two(discount))]),
        leaf('PrezzoTotale', total === null ? null : two(total)),
        leaf('AliquotaIVA', rate === null ? null : two(rate)),
        optional('Natura', natura),
      ]),
    );
  }
  if (lines.length === 0) throw new FatturaPAError('the document has no line to invoice');

  // ---- the summary, one block per tax of the document ---------------------
  const summaries: SummaryModel[] = [];
  const summaryNodes: Node[] = [];
  for (const tax of input.taxes) {
    const rate = parseDecimal(text(tax['tax_rate']));
    const natura = text(tax['fatturapa_natura']);
    const base = checks.amount2(tax['base_amount'], 'ImponibileImporto (2.2.2.5)');
    const charged = checks.amount2(tax['tax_charged'], 'Imposta (2.2.2.6)');
    const reason = text(tax['exemption_reason']);
    summaryChecks(text(tax['tax_code']) ?? '', rate, natura, base, charged, checks);
    summaries.push({ rate, natura, base, tax: charged });
    summaryNodes.push(
      el('DatiRiepilogo', [
        leaf('AliquotaIVA', rate === null ? null : two(rate)),
        optional('Natura', natura),
        leaf('ImponibileImporto', base === null ? null : two(base)),
        leaf('Imposta', charged === null ? null : two(charged)),
        // The sentence of the books, where it fits: the Natura says the case
        // in the SdI's own list, and the sentence is its reference.
        natura === null || reason === null || reason.length > 100 || !LATIN.test(reason) ? null : leaf('RiferimentoNormativo', reason),
      ]),
    );
  }
  crossChecks(lines, summaries, checks);

  // ---- the general data --------------------------------------------------
  if (!/[0-9]/.test(number)) checks.add('00425', `The number ${number} (2.1.1.4) contains no digit.`);
  checks.text(number, 'Numero (2.1.1.4)', 20, false);
  const note = text(header['note']);
  const causali = note === null ? [] : (note.match(/[\s\S]{1,200}/g) ?? []);
  const total = text(header['amount_total']) === null ? null : checks.amount2(header['amount_total'], 'ImportoTotaleDocumento (2.1.1.9)');
  const preceding = input.preceding ?? null;
  const reference = (name: string, id: string | null, date: string | null = null): Node =>
    id === null ? null : el(name, [leaf('IdDocumento', checks.text(id, `${name} IdDocumento`, 20, false)), optional('Data', date)]);

  // ---- payment -----------------------------------------------------------
  const mode = PAYMENT_MEANS[text(header['payment_means_code']) ?? ''];
  const payable = text(header['amount_residual']) ?? text(header['amount_total']);
  const iban = text(header['payee_iban']) ?? (text(header['payee_account_scheme']) === 'iban' ? text(header['payee_account_identifier']) : null);
  const payment: Node =
    mode === undefined || payable === null || docType !== 'sale_invoice'
      ? null
      : el('DatiPagamento', [
          leaf('CondizioniPagamento', 'TP02'),
          el('DettaglioPagamento', [
            leaf('ModalitaPagamento', mode),
            optional('DataScadenzaPagamento', text(header['due_date'])),
            leaf('ImportoPagamento', (() => {
              const amount = checks.amount2(payable, 'ImportoPagamento (2.4.2.6)');
              return amount === null ? null : two(amount);
            })()),
            optional('IBAN', iban === null ? null : iban.replace(/\s/g, '')),
            optional('BIC', text(header['payee_bic'])),
          ]),
        ]);

  // ---- the file ----------------------------------------------------------
  const root = el(
    'p:FatturaElettronica',
    [
      el('FatturaElettronicaHeader', [
        el('DatiTrasmissione', [
          transmitter === null ? el('IdTrasmittente', [leaf('IdPaese', null), leaf('IdCodice', null)]) : idFiscale('IdTrasmittente', transmitter),
          leaf('ProgressivoInvio', progressive),
          leaf('FormatoTrasmissione', formato),
          leaf('CodiceDestinatario', codiceDestinatario),
          optional('PECDestinatario', pecDestinatario),
        ]),
        el('CedentePrestatore', [
          el('DatiAnagrafici', [
            sellerVat === null ? el('IdFiscaleIVA', [leaf('IdPaese', null), leaf('IdCodice', null)]) : idFiscale('IdFiscaleIVA', sellerVat),
            optional('CodiceFiscale', sellerFiscalCode),
            el('Anagrafica', leaf('Denominazione', checks.text(sellerName, 'CedentePrestatore Denominazione', 80))),
            leaf('RegimeFiscale', regime),
          ]),
          sede('Sede', sellerAddress, 'CedentePrestatore', checks),
        ]),
        el('CessionarioCommittente', [
          el('DatiAnagrafici', [
            buyerVat === null ? null : idFiscale('IdFiscaleIVA', buyerVat),
            optional('CodiceFiscale', buyerFiscalCode),
            el('Anagrafica', leaf('Denominazione', checks.text(buyerName, 'CessionarioCommittente Denominazione', 80))),
          ]),
          sede('Sede', buyerAddress, 'CessionarioCommittente', checks),
        ]),
      ]),
      el('FatturaElettronicaBody', [
        el('DatiGenerali', [
          el('DatiGeneraliDocumento', [
            leaf('TipoDocumento', tipoDocumento),
            leaf('Divisa', currency),
            leaf('Data', issueDate),
            leaf('Numero', number),
            total === null ? null : leaf('ImportoTotaleDocumento', two(total)),
            ...causali.map((piece) => leaf('Causale', checks.text(piece, 'Causale (2.1.1.11)', 200))),
          ]),
          reference('DatiOrdineAcquisto', text(header['order_reference'])),
          reference('DatiContratto', text(header['contract_reference'])),
          preceding === null ? null : reference('DatiFattureCollegate', text(preceding.number), text(preceding.issueDate)),
        ]),
        el('DatiBeniServizi', [...lineNodes, ...summaryNodes]),
        payment,
      ]),
    ],
    { versione: formato, 'xmlns:p': NAMESPACE },
  );

  return {
    content: `<?xml version="1.0" encoding="UTF-8"?>\n${serialise(root)}`,
    filename: `${transmitter?.country ?? 'IT'}${transmitter?.code ?? ''}_${progressive}.xml`,
    mediaType: 'application/xml',
    formato,
    tipoDocumento,
    requiresSignature: formato === 'FPA12',
    violations: checks.violations,
  };
}

const ONE: Decimal = { units: 1n, scale: 0 };

/** A value divided by 100, exactly: a percentage applied. */
const divide100 = (value: Decimal): Decimal => ({ units: value.units, scale: value.scale + 2 });

/** 00400, 00401, 00445 and the list itself, on one line. */
function lineChecks(id: string, rate: Decimal | null, natura: string | null, checks: Checks): void {
  if (rate === null) return;
  if (isZero(rate) && natura === null) {
    checks.add('00400', 'The line charges VAT at 0.00 and names no Natura (2.2.1.14) to say why.', id);
  }
  if (!isZero(rate) && natura !== null) {
    checks.add('00401', `The line charges VAT at ${two(rate)} % and names the Natura ${natura}, which is for a line that charges none.`, id);
  }
  naturaChecks(natura, checks, id);
}

function naturaChecks(natura: string | null, checks: Checks, line?: string): void {
  if (natura === null) return;
  if (GENERIC_NATURA.includes(natura)) {
    checks.add('00445', `${natura} is a generic Natura the SdI no longer accepts since 1 January 2021: the subdivision (${natura}.1, ${natura}.2…) says which case it is.`, line);
  } else if (NATURA[natura] === undefined) {
    checks.add('00200', `${natura} is not a Natura of the schema.`, line);
  }
}

/** 00429, 00430, 00421 on one summary block. */
function summaryChecks(code: string, rate: Decimal | null, natura: string | null, base: Decimal | null, tax: Decimal | null, checks: Checks): void {
  const what = code === '' ? 'A VAT group' : `The VAT group of ${code}`;
  if (rate === null) {
    checks.add('00200', `${what}: AliquotaIVA (2.2.2.1) is mandatory, and the group carries no rate.`);
    return;
  }
  if (isZero(rate) && natura === null) checks.add('00429', `${what} charges VAT at 0.00 and names no Natura (2.2.2.2): the pack gives the tax none.`);
  if (!isZero(rate) && natura !== null) checks.add('00430', `${what} charges VAT at ${two(rate)} % and names the Natura ${natura}.`);
  naturaChecks(natura, checks);
  if (base === null || tax === null) return;
  // 00421: Imposta = AliquotaIVA × ImponibileImporto / 100, half up to the cent.
  const expected = roundXPath(divide100(multiply(rate, base)), 2);
  if (compare(abs(subtract(expected, tax)), ONE_CENT) >= 0) {
    checks.add('00421', `${what}: Imposta (2.2.2.6) is ${two(tax)}, and ${two(rate)} % of ${two(base)} is ${two(expected)}.`);
  }
}

const key = (rate: Decimal | null, natura: string | null): string => `${rate === null ? '' : two(rate)}|${natura ?? ''}`;

/** 00419, 00443, 00444, 00422: the lines against the summary. */
function crossChecks(lines: LineModel[], summaries: SummaryModel[], checks: Checks): void {
  const summaryKeys = new Set(summaries.map((each) => key(each.rate, each.natura)));
  const summaryRates = new Set(summaries.map((each) => (each.rate === null ? '' : two(each.rate))));
  const summaryNature = new Set(summaries.map((each) => each.natura ?? ''));
  for (const line of lines) {
    if (line.rate === null) continue;
    if (!summaryRates.has(two(line.rate))) {
      checks.add('00443', `The line charges VAT at ${two(line.rate)} %, and no DatiRiepilogo (2.2.2) carries that rate.`, line.id);
    } else if (!summaryNature.has(line.natura ?? '')) {
      checks.add('00444', `The line names the Natura ${line.natura ?? '(none)'}, and no DatiRiepilogo (2.2.2) carries it.`, line.id);
    } else if (!summaryKeys.has(key(line.rate, line.natura))) {
      checks.add('00419', `No DatiRiepilogo (2.2.2) carries the rate ${two(line.rate)} % with the Natura ${line.natura ?? '(none)'} of this line.`, line.id);
    }
  }
  // 00422: per rate, the bases summarised are the totals of the lines, within one euro.
  const rates = new Set([...lines, ...summaries].map((each) => (each.rate === null ? null : two(each.rate))).filter((each): each is string => each !== null));
  for (const rate of rates) {
    const fromLines = sum(lines.filter((each) => each.rate !== null && two(each.rate) === rate && each.total !== null).map((each) => each.total as Decimal));
    const summarised = sum(summaries.filter((each) => each.rate !== null && two(each.rate) === rate && each.base !== null).map((each) => each.base as Decimal));
    if (compare(abs(subtract(fromLines, summarised)), ONE_EURO) >= 0) {
      checks.add(
        '00422',
        `At ${rate} %, ImponibileImporto (2.2.2.5) adds up to ${two(summarised)} and the lines' PrezzoTotale to ${two(fromLines)}: the SdI accepts a difference under one euro.`,
      );
    }
  }
}
