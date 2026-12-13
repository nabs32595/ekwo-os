/**
 * What the bookkeeping functions share: reading one row or saying why not,
 * turning codes into ids, and the currency a company keeps its books in.
 */

import { BooksError, type Backend } from './backend.js';

/** What to do about a company that is not there: find the ones that are. */
export const NO_SUCH_COMPANY =
  'list_companies (ekwo whoami on the command line) names the companies you are a member of, with their ids.';

/** The row, or a refusal naming what row level security did not return. */
export function only<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (row === undefined) {
    throw new BooksError(
      `not_found: ${what}. Either it does not exist, or your role on that company does not allow this.`,
    );
  }
  return row;
}


/** The row, or a refusal that says what was not visible rather than crashing. */
export function onlyVisible<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (row === undefined) {
    throw new BooksError(
      `not_found: ${what}. Either it does not exist or you are not a member of the company that holds it.`,
    );
  }
  return row;
}


/**
 * A list read one row past its limit, cut back to the limit.
 *
 * A list tool answers at most `limit` rows, and `count` is how many it
 * returned — which alone cannot tell a company that has fifty documents from
 * one that has five hundred. The reader asks for `limit + 1` rows and hands
 * them here: `truncated` is true when that extra row came back, so more rows
 * match than the answer holds. One row more is the whole cost; nothing is
 * counted a second time.
 *
 * `next_offset` is where the next page starts when the list was cut — the
 * `offset` the rows were read from, plus the rows returned — and null when
 * nothing is left, so a reader goes through a long list page by page instead
 * of stopping at its first one.
 */
export function cutAt<T>(
  rows: T[],
  limit: number,
  offset = 0,
): { rows: T[]; truncated: boolean; next_offset: number | null } {
  const truncated = rows.length > limit;
  return { rows: truncated ? rows.slice(0, limit) : rows, truncated, next_offset: truncated ? offset + limit : null };
}


/** `{ id: name }` for a set of rows, to put names next to foreign keys. */
export async function namesOf(
  backend: Backend,
  table: string,
  ids: (string | null | undefined)[],
): Promise<Record<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === 'string'))];
  if (wanted.length === 0) return {};
  const rows = await backend.select<{ id: string; name: string }>({
    table,
    columns: ['id', 'name'],
    where: [{ column: 'id', op: 'in', value: wanted }],
  });
  return Object.fromEntries(rows.map((row) => [row.id, row.name]));
}


/**
 * The row a caller already created under this reference, if there is one.
 *
 * A creation that carries a `client_ref` is looked up before it is made, so a
 * caller that repeats itself after a dropped connection gets the first row
 * back rather than a second one. The lookup is a convenience and not the
 * guarantee: two callers racing each other both find nothing, and the unique
 * index on `(company_id, client_ref)` is what refuses the slower one.
 */
export async function createdBefore(
  backend: Backend,
  table: 'contacts' | 'documents' | 'payments' | 'contact_tax_certificates',
  company: string,
  clientRef: string | undefined,
  columns: string[],
): Promise<Record<string, unknown> | undefined> {
  if (clientRef === undefined) return undefined;
  const rows = await backend.select<Record<string, unknown>>({
    table,
    columns,
    where: [
      { column: 'company_id', op: 'eq', value: company },
      { column: 'client_ref', op: 'eq', value: clientRef },
    ],
  });
  return rows[0];
}

/** Resolves codes to ids in one query, and says which code was unknown. */
/**
 * The currency an amount is in when the caller names none: the company's own.
 *
 * Never a literal. A company that keeps its books in Canadian dollars would
 * get a euro invoice out of a euro written here, and a wrong answer is worse
 * than a refusal. `companies.currency_code` is never null, so there is always
 * one to find.
 */
export async function companyCurrency(backend: Backend, company: string): Promise<string> {
  const rows = await backend.select<{ currency_code: string }>({
    table: 'companies',
    columns: ['currency_code'],
    where: [{ column: 'id', op: 'eq', value: company }],
  });
  const currency = rows[0]?.currency_code;
  if (currency === undefined) {
    throw new BooksError(
      `not_found: company ${company}. Either it does not exist or you are not a member of it.`,
      { hint: NO_SUCH_COMPANY },
    );
  }
  return currency;
}

/**
 * The decimals the company's currency is written with, from the same two
 * rows `rounding_of()` reads: `companies.currency_code`, then
 * `currencies.decimal_places`. Null when either is not visible, and the
 * caller keeps the scale of the amounts it was given rather than guessing.
 * Null too when the reading is refused or the installation is older than the
 * column: a total is still given, never an error in its place.
 */
export async function companyDecimals(backend: Backend, company: string): Promise<number | null> {
  try {
    return await readCompanyDecimals(backend, company);
  } catch {
    return null;
  }
}

async function readCompanyDecimals(backend: Backend, company: string): Promise<number | null> {
  const companies = await backend.select<{ currency_code: string }>({
    table: 'companies',
    columns: ['currency_code'],
    where: [{ column: 'id', op: 'eq', value: company }],
  });
  const currency = companies[0]?.currency_code;
  if (currency === undefined) return null;
  const currencies = await backend.select<{ decimal_places: number | string | null }>({
    table: 'currencies',
    columns: ['decimal_places'],
    where: [{ column: 'code', op: 'eq', value: currency }],
  });
  const decimals = currencies[0]?.decimal_places;
  return decimals === null || decimals === undefined ? null : Number(decimals);
}

/**
 * How a bank of the company's country identifies an account, as its pack
 * declares it. Null where the pack declares none, which readers take as a
 * free-text account number and never as an IBAN.
 */
export async function companyBankAccountScheme(backend: Backend, company: string): Promise<string | null> {
  const companies = await backend.select<{ country: string }>({
    table: 'companies',
    columns: ['country'],
    where: [{ column: 'id', op: 'eq', value: company }],
  });
  const country = companies[0]?.country;
  if (country === undefined) {
    throw new BooksError(
      `not_found: company ${company}. Either it does not exist or you are not a member of it.`,
      { hint: NO_SUCH_COMPANY },
    );
  }
  const rows = await backend.select<{ bank_account_scheme: string | null }>({
    table: 'country_defaults',
    columns: ['bank_account_scheme'],
    where: [{ column: 'country', op: 'eq', value: country }],
  });
  return rows[0]?.bank_account_scheme ?? null;
}

export async function idsByCode(
  backend: Backend,
  table: 'accounts' | 'taxes' | 'journals',
  company: string,
  codes: string[],
): Promise<Map<string, string>> {
  const singular = { accounts: 'account', taxes: 'tax', journals: 'journal' }[table];
  const wanted = [...new Set(codes)];
  if (wanted.length === 0) return new Map();
  const rows = await backend.select<{ id: string; code: string }>({
    table,
    columns: ['id', 'code'],
    where: [
      { column: 'company_id', op: 'eq', value: company },
      { column: 'code', op: 'in', value: wanted },
    ],
  });
  const found = new Map(rows.map((row) => [row.code, row.id]));
  for (const code of wanted) {
    if (!found.has(code)) {
      throw new BooksError(
        `unknown_${singular}_code: no ${singular} "${code}" in this company. list_accounts, get_company and the ekwo://companies/{id}/taxes resource say what exists.`,
      );
    }
  }
  return found;
}

/**
 * A function of a module's schema absent from the database: PostgREST's `PGRST202`
 * or Postgres's `42883`, by code where the route keeps it, by its sentence
 * where it does not. A module's migrations are not counted by
 * `ekwo_schema_version()`, so a read a module added later is found missing by
 * this, and answered as absent rather than as an error.
 */
export function functionAbsent(error: unknown, fn: string): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  if (!message.includes(fn)) return false;
  return code === 'PGRST202' || code === '42883' || /could not find the function|function [^(\s]+\(.*\) does not exist|PGRST202|42883/i.test(message);
}
