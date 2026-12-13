/**
 * Issuing the electronic invoice of a posted sale, for every surface at once.
 *
 * The MCP server and the command line call these four functions with their
 * own `Backend`, which acts as the person signed in:
 *
 *   - `validateEinvoice()` writes the file and says what is wrong with it,
 *     and records nothing. A question, asked as often as one likes.
 *   - `issueEinvoice()` writes it and keeps it — the exact text, its
 *     checksum, the rules it breaks — through `einvoicing.record_issue()`;
 *     and, given a transport and asked to, sends it: a transmission recorded
 *     as prepared, the file handed over, and what the transport answered
 *     recorded beside it, in its own words.
 *   - `einvoiceStatus()` is what is known of a document: its files, its
 *     sendings and every answer; given the transport that sent it, it asks
 *     that transport again and records what it says.
 *   - `listEinvoiceTransmissions()` is every sending of a company, or of one
 *     document.
 *
 * The rules that matter are the database's: a document that is not a posted
 * sale, a profile that is not the pack's, a file that breaks a rule, a second
 * sending of a document already on its way, a state that would move backwards
 * — each is refused there, by name, for this code and for any other client.
 * What is here is what only a program can do: run the brick, compute a
 * checksum, call a transport.
 */

import { createHash } from 'node:crypto';
import { BooksError, type Backend, type Row } from '../books/backend.js';
import { addDecimals } from '../books/format.js';
import { companyCurrency, cutAt, onlyVisible } from '../books/shared.js';
import { fiscalRegime, generatedNow } from './fiscalisation.js';
import { einvoiceFormat, type EinvoiceSource, type EinvoiceViolation } from './formats.js';
import {
  CLOSED_STATES,
  TransportError,
  type EinvoiceFile,
  type EinvoiceTransport,
  type ElectronicAddress,
  type TransmissionOutcome,
  type TransmissionState,
} from './transport.js';

const SCHEMA = 'einvoicing';

/** What the bricks read of `document_header`, every date and amount as the text the database holds. */
const HEADER = [
  'document_id', 'company_id', 'doc_type', 'state', 'number', 'language',
  'document_date::text', 'due_date::text', 'delivery_date::text', 'tax_point_date::text',
  'currency_code', 'amount_untaxed::text', 'amount_tax::text', 'amount_total::text', 'amount_paid::text',
  'amount_residual::text', 'payment_terms', 'payment_means_code', 'payment_reference', 'payee_iban', 'payee_bic',
  'payee_account_scheme', 'payee_account_identifier', 'payee_bank_scheme', 'payee_bank_identifier',
  'buyer_reference', 'order_reference', 'contract_reference', 'project_reference', 'note',
  'seller_name', 'seller_legal_name', 'seller_legal_form', 'seller_vat_number', 'seller_registration_number',
  'seller_address_line1', 'seller_address_line2', 'seller_postal_code', 'seller_city', 'seller_country',
  'seller_region', 'seller_email', 'seller_phone',
  'buyer_name', 'buyer_vat_number', 'buyer_registration_number', 'buyer_address_line1', 'buyer_address_line2',
  'buyer_postal_code', 'buyer_city', 'buyer_country', 'buyer_region', 'buyer_email',
  'delivery_address_line1', 'delivery_postal_code', 'delivery_city', 'delivery_country',
  'seller_peppol_scheme', 'seller_peppol_identifier', 'buyer_peppol_scheme', 'buyer_peppol_identifier',
  'einvoice_profile',
  'seller_activity_code', 'seller_activity_scheme', 'seller_activity_description',
  'seller_identifiers', 'buyer_identifiers', 'buyer_phone',
];

/** What the bricks read of `document_line_items`. */
const LINES = [
  'sequence', 'line_type', 'item_name', 'item_description', 'seller_item_identifier',
  'quantity::text', 'unit_code', 'unit_price::text', 'discount_percent::text', 'unit_price_includes_tax',
  'amount_untaxed::text', 'vat_category', 'vat_rate::text', 'tax_id', 'tax_exemption_code', 'attributes',
];

/** What the bricks read of `document_tax_summary`. */
const TAXES = [
  'tax_id', 'tax_code', 'vat_category', 'tax_rate::text', 'base_amount::text', 'tax_charged::text',
  'exemption_code', 'exemption_reason',
];

/** An issue as it is handed back: everything but the file itself, which is asked for by name. */
const ISSUE = [
  'id', 'company_id', 'document_id', 'sequence', 'profile', 'brick', 'specification', 'filename',
  'media_type', 'byte_size', 'checksum', 'violations', 'sendable', 'issued_at', 'issued_by',
];

const TRANSMISSION = [
  'id', 'company_id', 'document_id', 'issue_id', 'sequence', 'channel', 'service', 'reference',
  'state', 'state_at', 'message', 'prepared_at', 'prepared_by',
];

const EVENT = [
  'transmission_id', 'sequence', 'state', 'reference', 'message', 'detail', 'occurred_at', 'recorded_at',
  'recorded_by',
];

/** SHA-256 of a file as UTF-8, in lower-case hexadecimal: what the database computes again. */
export function einvoiceChecksum(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

/** A file written from the books, before anything was recorded. */
export interface ProducedEinvoice {
  document_id: string;
  company_id: string;
  doc_type: string;
  number: string | null;
  profile: string;
  brick: string;
  syntax: string;
  specification: string;
  filename: string;
  media_type: string;
  checksum: string;
  byte_size: number;
  violations: EinvoiceViolation[];
  sendable: boolean;
  content: string;
  sender: ElectronicAddress | null;
  recipient: ElectronicAddress | null;
}

/** The three views of one document, and the invoice it credits where it is a credit note. */
export async function readEinvoiceSource(backend: Backend, documentId: string): Promise<EinvoiceSource> {
  const header = onlyVisible(
    await backend.select<Row>({
      table: 'document_header',
      columns: HEADER,
      where: [{ column: 'document_id', op: 'eq', value: documentId }],
    }),
    `document ${documentId}`,
  );
  const [lines, taxes, documents] = await Promise.all([
    backend.select<Row>({
      table: 'document_line_items',
      columns: LINES,
      where: [{ column: 'document_id', op: 'eq', value: documentId }],
      order: [{ column: 'sequence' }],
    }),
    backend.select<Row>({
      table: 'document_tax_summary',
      columns: TAXES,
      where: [{ column: 'document_id', op: 'eq', value: documentId }],
      order: [{ column: 'tax_code' }],
    }),
    backend.select<{ reversed_document_id: string | null; entry_id: string | null; exchange_rate: string; company_id: string }>({
      table: 'documents',
      columns: ['reversed_document_id', 'entry_id', 'exchange_rate::text', 'company_id'],
      where: [{ column: 'id', op: 'eq', value: documentId }],
    }),
  ]);

  let preceding: EinvoiceSource['preceding'] = null;
  const credited = documents[0]?.reversed_document_id ?? null;
  if (credited !== null) {
    const [original] = await backend.select<{ number: string | null; document_date: string | null }>({
      table: 'documents',
      columns: ['number', 'document_date::text'],
      where: [{ column: 'id', op: 'eq', value: credited }],
    });
    if (original?.number) preceding = { number: original.number, issueDate: original.document_date ?? null, documentId: credited };
  }
  const accounting = documents[0] === undefined ? null : await accountingOf(backend, documents[0], header, taxes);
  return { header, lines, taxes, preceding, issuedAt: generatedNow(), accounting };
}

/**
 * The company's side of a document in another currency: its currency, the
 * rate the document was posted at, and the tax of each tax code as the
 * entry posted it — the tax lines of the entry, in the company's currency,
 * by tax. Null for a document in the company's currency, or not posted.
 */
async function accountingOf(
  backend: Backend,
  document: { entry_id: string | null; exchange_rate: string; company_id: string },
  header: Row,
  taxes: Row[],
): Promise<EinvoiceSource['accounting']> {
  const currency = await companyCurrency(backend, document.company_id);
  if (String(header['currency_code']).toUpperCase() === currency.toUpperCase() || document.entry_id === null) return null;
  const posted = await backend.select<{ tax_id: string | null; debit: string; credit: string }>({
    table: 'entry_lines',
    columns: ['tax_id', 'debit::text', 'credit::text'],
    where: [
      { column: 'entry_id', op: 'eq', value: document.entry_id },
      { column: 'tax_line', op: 'eq', value: true },
      { column: 'posting_type', op: 'eq', value: 'tax' },
    ],
  });
  const byTax: Record<string, string> = {};
  for (const tax of taxes) {
    const lines = posted.filter((line) => line.tax_id !== null && line.tax_id === tax['tax_id']);
    // A tax is charged on one side of the entry: its amount is the size of the difference.
    const net = addDecimals(lines.flatMap((line) => [line.credit, `-${line.debit}`]));
    byTax[String(tax['tax_code'])] = net.replace(/^-/, '');
  }
  return { currency, rate: document.exchange_rate, taxes: byTax };
}

/**
 * The source as a brick under a fiscalisation regime reads it: each tax with
 * the attributes the pack gives it, each line with the ones the pack gives
 * every line under its own (`document_lines.attributes`, which win), and — for a credit note — the identifier the authority gave the
 * invoice it credits, where it cleared one. The attributes are the pack's
 * data, `einvoicing.fiscalisation` compiled; a key the row holds already
 * stays as the row holds it.
 */
async function withRegime(backend: Backend, source: EinvoiceSource): Promise<EinvoiceSource> {
  const regime = await fiscalRegime(backend, String(source.header['company_id']));
  const taxAttributes = regime?.tax_attributes ?? {};
  const lineAttributes = regime?.line_attributes ?? {};
  let preceding = source.preceding;
  if (preceding !== null && preceding.documentId !== undefined) {
    const attempts = await backend.select<{ identifier: string | null }>({
      schema: SCHEMA,
      table: 'clearances',
      columns: ['identifier'],
      where: [{ column: 'document_id', op: 'eq', value: preceding.documentId }],
      order: [{ column: 'attempt', ascending: false }],
    });
    preceding = { ...preceding, identifier: attempts.find((attempt) => attempt.identifier !== null)?.identifier ?? null };
  }
  return {
    ...source,
    taxes: source.taxes.map((tax) => ({ ...(taxAttributes[String(tax['tax_code'])] ?? {}), ...withoutNulls(tax) })),
    lines: source.lines.map(({ attributes, ...line }) => ({ ...lineAttributes, ...attributesOf(attributes), ...withoutNulls(line) })),
    preceding,
  };
}

/** A line's own attributes, as the view publishes them: an object of texts, or JSON text of one. */
function attributesOf(value: unknown): Row {
  const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  return parsed as Row;
}

/** A row without its empty columns, so that an attribute is not hidden by a column that says nothing. */
const withoutNulls = (row: Row): Row => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null && value !== undefined));

function addressOf(header: Row, side: 'seller' | 'buyer'): ElectronicAddress | null {
  const scheme = header[`${side}_peppol_scheme`];
  const id = header[`${side}_peppol_identifier`];
  return typeof scheme === 'string' && typeof id === 'string' ? { scheme, id } : null;
}

/**
 * Refuses, by name, a document that is not a posted sale: what an electronic
 * invoice and a fiscal record are both written from. The database refuses it
 * again; this says so before a brick is run.
 */
export function assertPostedSale(header: Row, documentId: string): void {
  const what = `${String(header['doc_type'])} ${String(header['number'] ?? documentId)}`;
  if (header['doc_type'] !== 'sale_invoice' && header['doc_type'] !== 'sale_credit_note') {
    throw new BooksError(
      `document_not_a_sale: ${what} is not a sale invoice or a sale credit note, and only a sale is issued electronically by its seller.`,
    );
  }
  if (header['state'] !== 'posted') {
    throw new BooksError(
      `document_not_posted: ${what} is ${String(header['state'])}, and only a posted document is issued: post it first, and the file says what the books say.`,
      { hint: 'post_document (ekwo post <document>) books it; --dry-run shows the entry first.' },
    );
  }
}

/** What only the caller of a writer can say. */
export interface ProduceOptions {
  /**
   * The moment the file is issued, ISO 8601 with its offset. Now, on this
   * machine, when left out: a format that carries the moment of issuance
   * writes the moment it is written, never the date of the books.
   */
  issuedAt?: string;
}

/**
 * Writes the file of a posted sale, in the profile of its company's country
 * pack, and says which rules it breaks. Records nothing.
 */
export async function produceEinvoice(backend: Backend, documentId: string, options: ProduceOptions = {}): Promise<ProducedEinvoice> {
  const read = await readEinvoiceSource(backend, documentId);
  const { header } = read;
  assertPostedSale(header, documentId);

  const format = einvoiceFormat(header['einvoice_profile'] as string | null);
  const timed = options.issuedAt === undefined ? read : { ...read, issuedAt: options.issuedAt };
  const source = format.readsRegime === true ? await withRegime(backend, timed) : timed;
  const written = format.write(source);
  return {
    document_id: documentId,
    company_id: String(header['company_id']),
    doc_type: String(header['doc_type']),
    number: (header['number'] as string | null) ?? null,
    profile: format.profile,
    brick: format.brick,
    syntax: format.syntax,
    specification: format.specification,
    filename: written.filename,
    media_type: format.mediaType,
    checksum: einvoiceChecksum(written.content),
    byte_size: Buffer.byteLength(written.content, 'utf8'),
    violations: written.violations,
    sendable: written.violations.length === 0,
    content: written.content,
    sender: addressOf(header, 'seller'),
    recipient: addressOf(header, 'buyer'),
  };
}

export interface ValidateEinvoiceArgs {
  document_id: string;
  /** Hand the file back too. Left out, the answer is what is wrong with it. */
  include_file?: boolean;
  /** The moment of issuance a format carries, ISO 8601 with its offset. Now when left out. */
  issued_at?: string;
}

/** The file a posted sale would be issued as, and every rule it breaks. Nothing is recorded. */
export async function validateEinvoice(backend: Backend, args: ValidateEinvoiceArgs): Promise<Row> {
  const produced = await produceEinvoice(backend, args.document_id, args.issued_at === undefined ? {} : { issuedAt: args.issued_at });
  const { content, sender, recipient, ...rest } = produced;
  return {
    ...rest,
    sender,
    recipient,
    ...(args.include_file === true ? { file: content } : {}),
    note: produced.sendable
      ? 'The file breaks no rule this release re-reads. Nothing was recorded: einvoicing_issue keeps it and sends it.'
      : 'The file breaks the rules listed, and a file that breaks one is not sent. They are completed in the books — an address, a due date, a reference — not in the file. Nothing was recorded.',
  };
}

export interface IssueEinvoiceArgs {
  document_id: string;
  /** Send it as well, through `transport`. Left out, the file is kept and nothing leaves. */
  send?: boolean;
  /** Hand the file back too. */
  include_file?: boolean;
  /** The moment of issuance a format carries, ISO 8601 with its offset. Now when left out. */
  issued_at?: string;
}

/** Every column of an issue but the file. */
function withoutContent(issue: Row): Row {
  return Object.fromEntries(Object.entries(issue).filter(([key]) => key !== 'content'));
}

async function rpcOne(backend: Backend, fn: string, args: Record<string, unknown>): Promise<Row> {
  const [row] = await backend.rpc<Row>(fn, args, SCHEMA);
  if (row === undefined) throw new BooksError(`einvoicing_no_answer: ${SCHEMA}.${fn} answered nothing`);
  return row;
}

async function recordOutcome(
  backend: Backend,
  transmissionId: string,
  outcome: { state: TransmissionState; reference?: string | null; message?: string | null; detail?: unknown; occurredAt?: string | null },
): Promise<Row> {
  return rpcOne(backend, 'record_transmission_outcome', {
    p_transmission_id: transmissionId,
    p_state: outcome.state,
    p_reference: outcome.reference ?? null,
    p_message: outcome.message ?? null,
    p_detail: outcome.detail === undefined || outcome.detail === null ? null : outcome.detail,
    p_occurred_at: outcome.occurredAt ?? null,
  });
}

/**
 * Hands one recorded file to a transport, and records what it answered — or
 * that it could not take the file, in the words of the error.
 */
async function sendThrough(
  backend: Backend,
  transport: EinvoiceTransport,
  produced: ProducedEinvoice,
  issue: Row,
): Promise<Row> {
  const transmission = await rpcOne(backend, 'record_transmission', {
    p_issue_id: issue['id'],
    p_channel: transport.channel,
    p_service: transport.service,
  });
  const file: EinvoiceFile = {
    filename: produced.filename,
    mediaType: produced.media_type,
    content: produced.content,
    checksum: produced.checksum,
    profile: produced.profile,
  };
  let answer;
  try {
    answer = await transport.send(file, {
      companyId: produced.company_id,
      documentId: produced.document_id,
      documentNumber: produced.number,
      docType: produced.doc_type,
      issueId: String(issue['id']),
      transmissionId: String(transmission['id']),
      sender: produced.sender,
      recipient: produced.recipient,
    });
  } catch (error) {
    const refused = error instanceof TransportError ? error : null;
    return recordOutcome(backend, String(transmission['id']), {
      state: refused?.state ?? 'failed',
      message: error instanceof Error ? error.message : String(error),
      detail: refused?.detail ?? null,
    });
  }
  return recordOutcome(backend, String(transmission['id']), {
    state: answer.state ?? 'submitted',
    reference: answer.reference,
    message: answer.message ?? null,
    detail: answer.detail ?? null,
  });
}

/**
 * Writes the file of a posted sale and keeps it; sends it too when asked and
 * given a transport. The same file twice is one issue, and a document already
 * on its way is refused by the database rather than sent twice.
 */
export async function issueEinvoice(
  backend: Backend,
  args: IssueEinvoiceArgs,
  transport?: EinvoiceTransport,
): Promise<Row> {
  if (args.send === true && transport === undefined) {
    throw new BooksError(
      'no_transport: sending was asked for and no transport is configured. The file can be issued and kept without one; sending it needs one — the directory transport writes it to a folder.',
      { hint: 'ekwo einvoice issue <document> --send --to <directory>; for the MCP server, EKWO_EINVOICE_DIRECTORY.' },
    );
  }
  const produced = await produceEinvoice(backend, args.document_id, args.issued_at === undefined ? {} : { issuedAt: args.issued_at });
  const issue = await rpcOne(backend, 'record_issue', {
    p_document_id: produced.document_id,
    p_profile: produced.profile,
    p_brick: produced.brick,
    p_specification: produced.specification,
    p_filename: produced.filename,
    p_media_type: produced.media_type,
    p_content: produced.content,
    p_checksum: produced.checksum,
    p_violations: produced.violations,
  });

  const transmission = args.send === true && transport !== undefined ? await sendThrough(backend, transport, produced, issue) : null;
  return {
    document_id: produced.document_id,
    number: produced.number,
    doc_type: produced.doc_type,
    issue: withoutContent(issue),
    violations: produced.violations,
    sendable: produced.sendable,
    transmission,
    ...(args.include_file === true ? { file: produced.content } : {}),
    note:
      transmission === null
        ? produced.sendable
          ? 'Issued and kept, and nothing has left. Sending it is einvoicing_issue with send, or ekwo einvoice issue --send.'
          : 'Kept as it was written, with the rules it breaks; a file that breaks one is not sent. Complete the books and issue it again: the new file is a new issue.'
        : (CLOSED_STATES as readonly unknown[]).includes(transmission['state'])
          ? `The sending is ${String(transmission['state'])}: ${String(transmission['message'] ?? 'no word came with it')}. It is recorded, and the document may be sent again.`
          : `Handed over, as ${String(transmission['reference'])}. A reference is not a delivery: einvoicing_status asks again.`,
  };
}

export interface EinvoiceStatusArgs {
  document_id: string;
  /** Ask the transport again about the sending that is still open, and record what it says. */
  refresh?: boolean;
}

/**
 * Everything known of the electronic invoice of one document: its files,
 * every sending and every answer. Asked to refresh and given the transport the
 * open sending went through, asks it again and records the answer.
 */
export async function einvoiceStatus(
  backend: Backend,
  args: EinvoiceStatusArgs,
  transport?: EinvoiceTransport,
): Promise<Row> {
  const transmissionsOf = () =>
    backend.select<Row>({
      schema: SCHEMA,
      table: 'transmissions',
      columns: TRANSMISSION,
      where: [{ column: 'document_id', op: 'eq', value: args.document_id }],
      order: [{ column: 'sequence' }],
    });

  let transmissions = await transmissionsOf();
  const open = transmissions.find((t) => !(CLOSED_STATES as readonly unknown[]).includes(t['state']));
  let asked: Row | null = null;
  if (args.refresh === true && open !== undefined) {
    if (transport === undefined) {
      throw new BooksError('no_transport: asking again was requested and no transport is configured to ask.');
    }
    if (open['channel'] !== transport.channel || (open['service'] ?? null) !== transport.service || open['reference'] === null) {
      asked = {
        asked: false,
        why:
          open['reference'] === null
            ? 'the open sending has no reference yet, so there is nothing to ask about'
            : `the open sending went through ${String(open['service'] ?? open['channel'])}, and the transport configured here is ${String(transport.service ?? transport.channel)}`,
      };
    } else {
      let outcome: TransmissionOutcome;
      try {
        outcome = await transport.status(String(open['reference']));
      } catch (error) {
        // The transport could not be asked: nothing about the sending changed.
        asked = { asked: true, answered: false, message: error instanceof Error ? error.message : String(error) };
        outcome = { state: open['state'] as TransmissionOutcome['state'] };
      }
      if (asked === null) {
        await recordOutcome(backend, String(open['id']), {
          state: outcome.state,
          message: outcome.message ?? null,
          detail: outcome.detail ?? null,
          occurredAt: outcome.occurredAt ?? null,
        });
        asked = { asked: true, answered: true, state: outcome.state, message: outcome.message ?? null };
        transmissions = await transmissionsOf();
      }
    }
  }

  const [issues, events] = await Promise.all([
    backend.select<Row>({
      schema: SCHEMA,
      table: 'issues',
      columns: ISSUE,
      where: [{ column: 'document_id', op: 'eq', value: args.document_id }],
      order: [{ column: 'sequence' }],
    }),
    transmissions.length === 0
      ? Promise.resolve([] as Row[])
      : backend.select<Row>({
          schema: SCHEMA,
          table: 'transmission_events',
          columns: EVENT,
          where: [{ column: 'transmission_id', op: 'in', value: transmissions.map((t) => String(t['id'])) }],
          order: [{ column: 'recorded_at' }, { column: 'sequence' }],
        }),
  ]);

  const current = transmissions[transmissions.length - 1] ?? null;
  return {
    document_id: args.document_id,
    issues,
    transmissions: transmissions.map((t) => ({ ...t, events: events.filter((e) => e['transmission_id'] === t['id']) })),
    state: current === null ? (issues.length === 0 ? 'not_issued' : 'issued') : current['state'],
    ...(asked === null ? {} : { refresh: asked }),
  };
}

export interface ListEinvoiceTransmissionsArgs {
  company_id: string;
  document_id?: string;
  state?: TransmissionState;
  limit?: number;
}

/** Every sending of a company, or of one of its documents, the latest first, with the file each one sent. */
export async function listEinvoiceTransmissions(backend: Backend, args: ListEinvoiceTransmissionsArgs): Promise<Row> {
  const where: { column: string; op: 'eq'; value: string }[] = [{ column: 'company_id', op: 'eq', value: args.company_id }];
  if (args.document_id !== undefined) where.push({ column: 'document_id', op: 'eq', value: args.document_id });
  if (args.state !== undefined) where.push({ column: 'state', op: 'eq', value: args.state });
  const limit = args.limit ?? 100;
  const { rows: transmissions, truncated } = cutAt(
    await backend.select<Row>({
      schema: SCHEMA,
      table: 'transmissions',
      columns: TRANSMISSION,
      where,
      order: [{ column: 'prepared_at', ascending: false }, { column: 'sequence', ascending: false }],
      limit: limit + 1,
    }),
    limit,
  );
  const issueIds = [...new Set(transmissions.map((t) => String(t['issue_id'])))];
  const documentIds = [...new Set(transmissions.map((t) => String(t['document_id'])))];
  const [issues, documents] = await Promise.all([
    issueIds.length === 0
      ? Promise.resolve([] as Row[])
      : backend.select<Row>({
          schema: SCHEMA,
          table: 'issues',
          columns: ['id', 'profile', 'filename', 'checksum', 'sequence'],
          where: [{ column: 'id', op: 'in', value: issueIds }],
        }),
    documentIds.length === 0
      ? Promise.resolve([] as Row[])
      : backend.select<Row>({
          table: 'documents',
          columns: ['id', 'doc_type', 'number'],
          where: [{ column: 'id', op: 'in', value: documentIds }],
        }),
  ]);
  const issueById = new Map(issues.map((issue) => [issue['id'], issue]));
  const documentById = new Map(documents.map((document) => [document['id'], document]));
  return {
    transmissions: transmissions.map((t) => ({
      ...t,
      document: documentById.get(t['document_id']) ?? null,
      file: issueById.get(t['issue_id']) ?? null,
    })),
    count: transmissions.length,
    truncated,
  };
}
