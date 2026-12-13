/**
 * The `crm` module, for every surface.
 *
 * Each verb is one function of the `crm` schema, called here once, so the MCP
 * server's `crm_*` tools and `ekwo crm …` run the very same thing. Nothing is
 * decided in this file: what a patch may name, what a won deal does — the
 * schema holds it, and refuses by name (`crm_<code>: …`). The words of its
 * enums are repeated below to be shown, and a test holds them to the schema.
 * What is here is the call, the arguments in the names
 * the functions take, and amounts read back as the decimal strings Postgres
 * holds.
 */

import { BooksError, type Backend, type Row } from '../books/backend.js';
import { amountIn, money } from '../books/format.js';
import { cutAt, functionAbsent } from '../books/shared.js';

/** The schema the module lives in, and the code of `public.modules`. */
export const CRM_SCHEMA = 'crm';

// The words of the schema's five enums, in the order the migration declares
// them, so that a model and a terminal can be told which values exist rather
// than guess. The enums of the `crm` schema stay the source: a test in
// `modules/crm/tests` reads each one with `enum_range()` and holds these lists
// to it, so the two never drift.

/** `crm.relationship_status`: where a relationship stands. */
export const CRM_RELATIONSHIP_STATUSES = [
  'new', 'contacted', 'in_discussion', 'client', 'partner', 'declined', 'dormant',
] as const;
export type CrmRelationshipStatus = (typeof CRM_RELATIONSHIP_STATUSES)[number];

/** `crm.priority`: how much attention a relationship is meant to get now. */
export const CRM_PRIORITIES = ['high', 'medium', 'low'] as const;
export type CrmPriority = (typeof CRM_PRIORITIES)[number];

/** `crm.segment_kind`: what a segment is for. */
export const CRM_SEGMENT_KINDS = ['taxonomy', 'segment', 'cohort', 'brand'] as const;
export type CrmSegmentKind = (typeof CRM_SEGMENT_KINDS)[number];

/** `crm.stage_outcome`: what reaching a stage means. */
export const CRM_STAGE_OUTCOMES = ['open', 'won', 'lost'] as const;
export type CrmStageOutcome = (typeof CRM_STAGE_OUTCOMES)[number];

/** `crm.activity_kind`: what happened. */
export const CRM_ACTIVITY_KINDS = [
  'note', 'email_out', 'email_in', 'call', 'meeting', 'message', 'signal', 'enrichment', 'task', 'system',
] as const;
export type CrmActivityKind = (typeof CRM_ACTIVITY_KINDS)[number];

/** The keys `crm.upsert_card()` accepts in its patch. The function refuses any other, by name. */
export interface CrmCardPatch {
  status?: CrmRelationshipStatus;
  priority?: CrmPriority;
  owner?: string | null;
  job_title?: string | null;
  linkedin_url?: string | null;
  source?: string | null;
  tags?: string[];
  no_outbound?: boolean;
  custom?: Record<string, unknown>;
}

export interface CrmSearchArgs {
  company_id: string;
  query?: string | undefined;
  status?: CrmRelationshipStatus | undefined;
  segment_id?: string | undefined;
  stage_id?: string | undefined;
  country?: string | undefined;
  language?: string | undefined;
  owner?: string | undefined;
  no_outbound?: boolean | undefined;
  active_since?: string | undefined;
  inactive_since?: string | undefined;
  limit?: number | undefined;
}

export interface CrmTimelineArgs {
  company_id: string;
  contact_id?: string | undefined;
  deal_id?: string | undefined;
  since?: string | undefined;
  kinds?: CrmActivityKind[] | undefined;
  limit?: number | undefined;
}

export interface CrmLogActivityArgs {
  company_id: string;
  /** The contact, by id. Or leave it out and name `email`. */
  contact_id?: string | undefined;
  /**
   * The contact by an e-mail address instead of an id: the contact and its
   * organisation are found, or created, by `crm.contact_from_email()`.
   */
  email?: string | undefined;
  /** The name of a contact created from `email`. The address when left out. */
  name?: string | undefined;
  kind: CrmActivityKind;
  subject?: string | undefined;
  body?: string | undefined;
  deal_id?: string | undefined;
  actor?: string | undefined;
  occurred_at?: string | undefined;
  link?: string | undefined;
  payload?: Record<string, unknown> | undefined;
  source?: string | undefined;
  source_ref?: string | undefined;
}

export interface CrmOpenDealArgs {
  company_id: string;
  pipeline_id: string;
  contact_id: string;
  title: string;
  amount?: string | number | undefined;
  /** Left out, `crm.open_deal()` takes the company's own currency. */
  currency_code?: string | undefined;
  expected_on?: string | undefined;
  external_url?: string | undefined;
  owner?: string | undefined;
}

const orNull = <T>(value: T | undefined): T | null => (value === undefined ? null : value);

async function call(backend: Backend, fn: string, args: Record<string, unknown>): Promise<Row[]> {
  return backend.rpc<Row>(fn, args, CRM_SCHEMA);
}

async function callOne(backend: Backend, fn: string, args: Record<string, unknown>): Promise<Row> {
  const [row] = await call(backend, fn, args);
  if (row === undefined || row === null) throw new BooksError(`crm_no_answer: ${CRM_SCHEMA}.${fn} answered nothing`);
  return row;
}

/** A deal as the table holds it, its amount a decimal string. */
function deal(row: Row): Row {
  return { ...row, amount: money(row['amount']) };
}

/** `crm.search_cards()`: the cards of a company, every filter optional. */
export async function crmSearch(
  backend: Backend,
  args: CrmSearchArgs,
): Promise<{ cards: Row[]; count: number; truncated: boolean }> {
  const limit = args.limit ?? 50;
  const read = await call(backend, 'search_cards', {
    p_company_id: args.company_id,
    p_query: orNull(args.query),
    p_status: orNull(args.status),
    p_segment_id: orNull(args.segment_id),
    p_stage_id: orNull(args.stage_id),
    p_country: orNull(args.country),
    p_language: orNull(args.language),
    p_owner: orNull(args.owner),
    p_no_outbound: orNull(args.no_outbound),
    p_active_since: orNull(args.active_since),
    p_inactive_since: orNull(args.inactive_since),
    p_limit: limit + 1,
  });
  const { rows: cards, truncated } = cutAt(read, limit);
  return { cards, count: cards.length, truncated };
}

/** `crm.card_of()`: one contact as one object, exactly as the function builds it. */
export async function crmCard(backend: Backend, args: { company_id: string; contact_id: string }): Promise<Row> {
  return callOne(backend, 'card_of', { p_company_id: args.company_id, p_contact_id: args.contact_id });
}

/** The media type of a vCard, for a file or a response that carries one. */
export const VCARD_MEDIA_TYPE = 'text/vcard';

/**
 * `crm.contact_vcard()`: one contact as the text of a vCard 3.0, for an
 * address book — built by the function, handed back as it wrote it.
 */
export async function crmContactVcard(
  backend: Backend,
  args: { company_id: string; contact_id: string },
): Promise<{ vcard: string; media_type: string }> {
  const [vcard] = (await call(backend, 'contact_vcard', {
    p_company_id: args.company_id,
    p_contact_id: args.contact_id,
  })) as unknown[];
  if (typeof vcard !== 'string') throw new BooksError(`crm_no_answer: ${CRM_SCHEMA}.contact_vcard answered nothing`);
  return { vcard, media_type: VCARD_MEDIA_TYPE };
}

/** `crm.segment_tree()`: every segment, in tree order, with its members now. */
export async function crmSegments(backend: Backend, args: { company_id: string }): Promise<{ segments: Row[]; count: number }> {
  const segments = await call(backend, 'segment_tree', { p_company_id: args.company_id });
  return { segments, count: segments.length };
}

/** `crm.board()`: one pipeline, or all of them, stage by stage. */
export async function crmBoard(
  backend: Backend,
  args: { company_id: string; pipeline_id?: string | undefined; include_closed?: boolean | undefined },
): Promise<Row> {
  return callOne(backend, 'board', {
    p_company_id: args.company_id,
    p_pipeline_id: orNull(args.pipeline_id),
    p_include_closed: args.include_closed ?? false,
  });
}

/** `crm.timeline()`: the activities of a contact or of a deal, latest first. */
export async function crmTimeline(
  backend: Backend,
  args: CrmTimelineArgs,
): Promise<{ activities: Row[]; count: number; truncated: boolean }> {
  const limit = args.limit ?? 50;
  const read = await call(backend, 'timeline', {
    p_company_id: args.company_id,
    p_contact_id: orNull(args.contact_id),
    p_deal_id: orNull(args.deal_id),
    p_since: orNull(args.since),
    p_kinds: orNull(args.kinds),
    p_limit: limit + 1,
  });
  const { rows: activities, truncated } = cutAt(read, limit);
  return { activities, count: activities.length, truncated };
}

/** `crm.upsert_card()`: the card created, or changed field by field. */
export async function crmUpsertCard(
  backend: Backend,
  args: { company_id: string; contact_id: string; patch: CrmCardPatch | Record<string, unknown> },
): Promise<{ card: Row }> {
  const card = await callOne(backend, 'upsert_card', {
    p_company_id: args.company_id,
    p_contact_id: args.contact_id,
    p_patch: args.patch,
  });
  return { card };
}

/**
 * How an activity named by an address found its contact: the contact and its
 * organisation, whether either was created, and whether the activity was a
 * replay of one already kept.
 */
export interface CrmEmailResolution {
  contact_id: string;
  organisation_id: string | null;
  address?: string;
  domain?: string;
  generic_domain?: boolean;
  contact_created: boolean;
  organisation_created: boolean;
  replayed: boolean;
}

/**
 * `crm.log_activity()`: one activity, written once per `(source, source_ref)`.
 *
 * Named by `email` rather than `contact_id`, it is `crm.log_activity_by_email()`
 * — the contact and the organisation of its domain found or created, never
 * an organisation for a generic domain — and `resolved` says what was found.
 * That function came with a later migration of the module; a database
 * whose module has not received it refuses by name, `crm_not_migrated`.
 */
export async function crmLogActivity(
  backend: Backend,
  args: CrmLogActivityArgs,
): Promise<{ activity: Row; resolved?: CrmEmailResolution }> {
  const common = {
    p_kind: args.kind,
    p_subject: orNull(args.subject),
    p_body: orNull(args.body),
    p_deal_id: orNull(args.deal_id),
    p_actor: orNull(args.actor),
    p_occurred_at: orNull(args.occurred_at),
    p_link: orNull(args.link),
    p_payload: orNull(args.payload),
    p_source: orNull(args.source),
    p_source_ref: orNull(args.source_ref),
  };
  if (args.contact_id !== undefined) {
    const activity = await callOne(backend, 'log_activity', {
      p_company_id: args.company_id,
      p_contact_id: args.contact_id,
      ...common,
    });
    return { activity };
  }
  if (args.email === undefined || args.email.trim() === '') {
    throw new BooksError('crm_bad_activity: an activity names its contact, by contact_id or by email');
  }
  let answer: Row;
  try {
    answer = await callOne(backend, 'log_activity_by_email', {
      p_company_id: args.company_id,
      p_email: args.email,
      ...common,
      p_name: orNull(args.name),
    });
  } catch (error) {
    if (functionAbsent(error, 'log_activity_by_email')) {
      throw new BooksError(
        'crm_not_migrated: this database\'s crm module does not find a contact by e-mail yet; name contact_id, or run `ekwo module migrate crm`',
      );
    }
    throw error;
  }
  const { activity, ...resolved } = answer as Row & { activity: Row };
  return { activity, resolved: resolved as unknown as CrmEmailResolution };
}

/** `crm.join_segment()`: in, or back in, with the membership remembered. */
export async function crmJoinSegment(
  backend: Backend,
  args: { company_id: string; segment_id: string; contact_id: string; added_by?: string | undefined; note?: string | undefined },
): Promise<{ membership: Row }> {
  const membership = await callOne(backend, 'join_segment', {
    p_company_id: args.company_id,
    p_segment_id: args.segment_id,
    p_contact_id: args.contact_id,
    p_added_by: orNull(args.added_by),
    p_note: orNull(args.note),
  });
  return { membership };
}

/** `crm.leave_segment()`: out, the membership kept with the day it ended. */
export async function crmLeaveSegment(
  backend: Backend,
  args: { company_id: string; segment_id: string; contact_id: string },
): Promise<{ membership: Row }> {
  const membership = await callOne(backend, 'leave_segment', {
    p_company_id: args.company_id,
    p_segment_id: args.segment_id,
    p_contact_id: args.contact_id,
  });
  return { membership };
}

/** `crm.open_deal()`: a deal at the first open stage of its pipeline. */
export async function crmOpenDeal(backend: Backend, args: CrmOpenDealArgs): Promise<{ deal: Row }> {
  const row = await callOne(backend, 'open_deal', {
    p_company_id: args.company_id,
    p_pipeline_id: args.pipeline_id,
    p_contact_id: args.contact_id,
    p_title: args.title,
    p_amount: args.amount === undefined ? null : amountIn(args.amount),
    p_currency_code: orNull(args.currency_code),
    p_expected_on: orNull(args.expected_on),
    p_external_url: orNull(args.external_url),
    p_owner: orNull(args.owner),
  });
  return { deal: deal(row) };
}

/** `crm.move_deal()`: to another stage; a won or lost one closes it. */
export async function crmMoveDeal(
  backend: Backend,
  args: { company_id: string; deal_id: string; stage_id: string },
): Promise<{ deal: Row }> {
  const row = await callOne(backend, 'move_deal', {
    p_company_id: args.company_id,
    p_deal_id: args.deal_id,
    p_stage_id: args.stage_id,
  });
  return { deal: deal(row) };
}

/**
 * `crm.attach_document()`: a document of the company — a quote, an order, an
 * invoice — carried by a deal. From then on, the answer recorded on a quote
 * moves the deal in the database: accepted wins it, declined loses it once
 * no other quote of it is alive, undone opens it again.
 */
export async function crmAttachDocument(
  backend: Backend,
  args: { company_id: string; deal_id: string; document_id: string },
): Promise<{ link: Row }> {
  const link = await callOne(backend, 'attach_document', {
    p_company_id: args.company_id,
    p_deal_id: args.deal_id,
    p_document_id: args.document_id,
  });
  return { link };
}

/** `crm.detach_document()`: the document off the deal that carried it; the deal stays where it is. */
export async function crmDetachDocument(
  backend: Backend,
  args: { company_id: string; document_id: string },
): Promise<{ link: Row }> {
  const link = await callOne(backend, 'detach_document', {
    p_company_id: args.company_id,
    p_document_id: args.document_id,
  });
  return { link };
}

/**
 * `crm.deal_of_document()`: the deal a document belongs to — its id, title,
 * amount and currency, its stage (id, name, outcome), `closed_at` and
 * `closed_outcome` — open, won or lost alike. `deal` is null when no deal
 * carries the document.
 *
 * The function came with a migration of the module after 0.26.0, and a
 * module's migrations are not counted by `ekwo_schema_version()`: where the
 * database does not have it yet, the read is absent — `available` false and
 * `deal` null — never an error.
 */
export async function crmDealOfDocument(
  backend: Backend,
  args: { company_id: string; document_id: string },
): Promise<{ deal: Row | null; available: boolean }> {
  let answer: unknown;
  try {
    [answer] = (await call(backend, 'deal_of_document', {
      p_company_id: args.company_id,
      p_document_id: args.document_id,
    })) as unknown[];
  } catch (error) {
    if (functionAbsent(error, 'deal_of_document')) return { deal: null, available: false };
    throw error;
  }
  if (answer === undefined || answer === null) return { deal: null, available: true };
  return { deal: deal(answer as Row), available: true };
}
