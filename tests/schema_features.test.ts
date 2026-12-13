/**
 * `SCHEMA_FEATURES`, `supports()`, and what `onSocle()` does with them.
 *
 * `tests/schema_floor.test.ts` runs the packages against a real database at
 * the floor. This file holds the decisions themselves to account, without a
 * database: which version has which feature, and what a backend asks for, or
 * refuses, depending on the version its database answers — including the
 * answer nobody plans for, no answer at all.
 */

import { describe, expect, it } from 'vitest';
import {
  SCHEMA_FEATURES,
  SCHEMA_MIN,
  backendSupports,
  createApiKey,
  createDocument,
  generalLedger,
  missingFeatures,
  onSocle,
  setLineProduct,
  setLineProducts,
  subledger,
  supports,
  type Backend,
  type SelectQuery,
} from '../packages/core/src/index.js';

describe('supports()', () => {
  it('answers from the version that introduced the feature', () => {
    expect(supports('0.20.0', 'tax_payee_name_i18n')).toBe(true);
    expect(supports('0.19.0', 'tax_payee_name_i18n')).toBe(false);
    expect(supports('0.21.0', 'agent_posting')).toBe(true);
    expect(supports('0.22.3', 'agent_posting')).toBe(true);
    expect(supports('0.20.9', 'agent_posting')).toBe(false);
  });

  it('never offers a feature on a version it cannot read', () => {
    for (const unknown of [null, undefined, '', '  ', 'next']) {
      expect(supports(unknown, 'tax_payee_name_i18n')).toBe(false);
    }
  });

  it('lists what a version lacks, in the order the features are declared', () => {
    expect(missingFeatures(SCHEMA_MIN)).toEqual(Object.keys(SCHEMA_FEATURES));
    expect(missingFeatures('0.20.0')).toEqual(['documents_in_one_statement', 'agent_posting', 'invoice_labels_by_pack', 'late_payment_mention', 'contact_statement', 'create_bank_account', 'archive_in_pages', 'subledger', 'ledger_by_contact', 'filing_short_name', 'statement_profile', 'portfolio_overview', 'quote_answer', 'stated_tax', 'buyer_certificates', 'account_identifier_pairs', 'currency_revaluation', 'exchange_rate_on', 'payment_deadline', 'line_product_naming', 'document_analytics', 'owed_on_documents', 'key_database_role', 'portfolio_lines', 'document_counts']);
    expect(missingFeatures('0.21.0')).toEqual(['invoice_labels_by_pack', 'late_payment_mention', 'contact_statement', 'create_bank_account', 'archive_in_pages', 'subledger', 'ledger_by_contact', 'filing_short_name', 'statement_profile', 'portfolio_overview', 'quote_answer', 'stated_tax', 'buyer_certificates', 'account_identifier_pairs', 'currency_revaluation', 'exchange_rate_on', 'payment_deadline', 'line_product_naming', 'document_analytics', 'owed_on_documents', 'key_database_role', 'portfolio_lines', 'document_counts']);
    expect(missingFeatures('0.24.0')).toEqual(['invoice_labels_by_pack', 'late_payment_mention', 'contact_statement', 'create_bank_account', 'archive_in_pages', 'subledger', 'ledger_by_contact', 'filing_short_name', 'statement_profile', 'portfolio_overview', 'quote_answer', 'stated_tax', 'buyer_certificates', 'account_identifier_pairs', 'currency_revaluation', 'exchange_rate_on', 'payment_deadline', 'line_product_naming', 'document_analytics', 'owed_on_documents', 'key_database_role', 'portfolio_lines', 'document_counts']);
    expect(missingFeatures('0.25.0')).toEqual(['subledger', 'ledger_by_contact', 'filing_short_name', 'statement_profile', 'portfolio_overview', 'quote_answer', 'stated_tax', 'buyer_certificates', 'account_identifier_pairs', 'currency_revaluation', 'exchange_rate_on', 'payment_deadline', 'line_product_naming', 'document_analytics', 'owed_on_documents', 'key_database_role', 'portfolio_lines', 'document_counts']);
    expect(missingFeatures('0.26.0')).toEqual(['stated_tax', 'buyer_certificates', 'account_identifier_pairs', 'currency_revaluation', 'exchange_rate_on', 'payment_deadline', 'line_product_naming', 'document_analytics', 'owed_on_documents', 'key_database_role', 'portfolio_lines', 'document_counts']);
    expect(missingFeatures('0.27.0')).toEqual(['stated_tax', 'buyer_certificates', 'account_identifier_pairs', 'currency_revaluation', 'exchange_rate_on', 'payment_deadline', 'line_product_naming', 'document_analytics', 'owed_on_documents', 'key_database_role', 'portfolio_lines', 'document_counts']);
    expect(missingFeatures('0.28.0')).toEqual(['line_product_naming', 'document_analytics', 'owed_on_documents', 'key_database_role', 'portfolio_lines', 'document_counts']);
    expect(missingFeatures('0.32.1')).toEqual(['line_product_naming', 'document_analytics', 'key_database_role', 'portfolio_lines', 'document_counts']);
    expect(missingFeatures('0.33.0')).toEqual(['key_database_role', 'portfolio_lines', 'document_counts']);
    expect(missingFeatures('0.34.0')).toEqual(['document_counts']);
    expect(missingFeatures('0.35.0')).toEqual(['document_counts']);
    expect(missingFeatures('0.36.0')).toEqual([]);
  });
});

/** A backend that records what it was asked and answers `version` for the marker. */
function recorder(version: string | Error): { inner: Backend; selects: SelectQuery[]; calls: string[] } {
  const selects: SelectQuery[] = [];
  const calls: string[] = [];
  const inner: Backend = {
    mode: 'sql',
    actingAs: undefined,
    async rpc<T>(fn: string): Promise<T[]> {
      calls.push(fn);
      if (fn === 'ekwo_schema_version') {
        if (version instanceof Error) throw version;
        return [version] as T[];
      }
      return [];
    },
    async rpcVoid(fn: string): Promise<void> {
      calls.push(fn);
    },
    async select<T>(query: SelectQuery): Promise<T[]> {
      selects.push(query);
      return [];
    },
    async insert<T>(): Promise<T[]> {
      return [];
    },
    async update<T>(): Promise<T[]> {
      return [];
    },
    async remove(): Promise<void> {},
    async close(): Promise<void> {},
  };
  return { inner, selects, calls };
}

const socle = async (): Promise<string> => 'ekwo';

describe('onSocle() on a database older than a feature', () => {
  it('leaves the columns of the feature out of a read, whatever their spelling', async () => {
    const { inner, selects } = recorder('0.20.0');
    const backend = onSocle(inner, socle);
    await backend.select({ table: 'companies', columns: ['id', 'agent_posting', 'name'] });
    await backend.select({ table: 'api_keys', columns: ['id', 'posting_mode::text', 'mode:posting_mode'] });
    // country-literal: `id` is the column of every table, not a country.
    expect(selects.map((s) => s.columns)).toEqual([['id', 'name'], ['id']]);
  });

  it('asks a table no feature touches without asking the version', async () => {
    const { inner, selects, calls } = recorder('0.20.0');
    const backend = onSocle(inner, socle);
    await backend.select({ table: 'accounts', columns: ['id', 'code'] });
    // country-literal: `id` is the column of every table, not a country.
    expect(selects[0]?.columns).toEqual(['id', 'code']);
    expect(calls).toEqual([]);
  });

  it('asks the version once, and only for a read that names a column of a feature', async () => {
    const { inner, calls } = recorder('0.20.0');
    const backend = onSocle(inner, socle);
    await backend.select({ table: 'companies', columns: ['name'] });
    expect(calls).toEqual([]);
    await backend.select({ table: 'companies', columns: ['name', 'agent_posting'] });
    await backend.select({ table: 'companies', columns: ['name', 'agent_posting'] });
    expect(calls.filter((c) => c === 'ekwo_schema_version')).toHaveLength(1);
  });

  it('leaves a module schema alone', async () => {
    const { inner, selects } = recorder('0.20.0');
    const backend = onSocle(inner, socle);
    await backend.select({ table: 'companies', schema: 'contracts', columns: ['id', 'agent_posting'] });
    // country-literal: `id` is the column of every table, not a country.
    expect(selects[0]?.columns).toEqual(['id', 'agent_posting']);
  });

  it('refuses a call and a write of the feature by name', async () => {
    const { inner, calls } = recorder('0.20.0');
    const backend = onSocle(inner, socle);
    await expect(backend.rpc('approve_document', { p_document_id: 'x' })).rejects.toThrow(
      /^schema_too_old_for: approve_document\(\) needs schema 0\.21\.0 \(agent_posting\), and this database is at 0\.20\.0/,
    );
    await expect(backend.update('companies', { agent_posting: 'review' }, [])).rejects.toThrow(
      /^schema_too_old_for: writing companies\.agent_posting/,
    );
    expect(calls).not.toContain('approve_document');
    expect(await backendSupports(backend, 'tax_payee_name_i18n')).toBe(true);
    expect(await backendSupports(backend, 'documents_in_one_statement')).toBe(false);
  });

  it('refuses the stated tax of a line by name below 0.28.0, before anything is written', async () => {
    const { inner, calls } = recorder('0.27.0');
    const backend = onSocle(inner, socle);
    await expect(
      createDocument(backend, {
        company_id: 'c',
        doc_type: 'sale_invoice',
        contact_id: 'k',
        document_date: '2026-06-15',
        lines: [{ name: 'Line', unit_price: '10.00', tax_id: 't', stated_tax_amount: '0.61' }],
      }),
    ).rejects.toThrow(/^schema_too_old_for: the stated tax of a line needs schema 0\.28\.0 \(stated_tax\), and this database is at 0\.27\.0/);
    expect(calls).not.toContain('create_document');
  });

  it('refuses naming the product of an issued line by name below 0.33.0, before anything is written', async () => {
    const { inner, calls } = recorder('0.32.1');
    const backend = onSocle(inner, socle);
    await expect(setLineProduct(backend, { line_id: 'l', product_id: 'p' })).rejects.toThrow(
      /^schema_too_old_for: set_line_product\(\) needs schema 0\.33\.0 \(line_product_naming\), and this database is at 0\.32\.1/,
    );
    await expect(setLineProducts(backend, { pairs: [{ line_id: 'l', product_id: 'p' }] })).rejects.toThrow(
      /^schema_too_old_for: set_line_products\(\) needs schema 0\.33\.0/,
    );
    expect(calls).not.toContain('set_line_product');
    expect(calls).not.toContain('set_line_products');
  });

  it('issues a key as before below 0.34.0, and refuses one for a database login by name', async () => {
    const { inner, selects, calls } = recorder('0.33.0');
    const sent: unknown[] = [];
    const answer = inner.rpc.bind(inner);
    inner.rpc = async <T>(fn: string, args?: Record<string, unknown>, schema?: string): Promise<T[]> => {
      if (fn !== 'create_api_key') return answer<T>(fn, args, schema);
      calls.push(fn);
      sent.push(args);
      return [{ api_key_id: 'k' }] as T[];
    };
    const backend = onSocle(inner, socle);
    const key = { company_id: 'c', name: 'BI tool', capabilities: ['entries.read'] };
    await createApiKey(backend, key);
    expect(sent).toEqual([{ p_company_id: 'c', p_name: 'BI tool', p_capabilities: ['entries.read'], p_expires_at: null, p_posting_mode: 'review' }]);
    await expect(createApiKey(backend, { ...key, database_role: 'bi_login' })).rejects.toThrow(
      /^schema_too_old_for: a key issued for a database login needs schema 0\.34\.0 \(key_database_role\), and this database is at 0\.33\.0/,
    );
    expect(calls.filter((c) => c === 'create_api_key')).toHaveLength(1);
    await backend.select({ table: 'api_keys', columns: ['id', 'posting_mode', 'database_role'] });
    // country-literal: `id` is the column of every table, not a country.
    expect(selects.at(-1)?.columns).toEqual(['id', 'posting_mode']);
  });

  it('reads the general ledger as before, and refuses by name what 0.26.0 brought to it', async () => {
    const { inner, calls } = recorder('0.25.0');
    const backend = onSocle(inner, socle);
    const period = { company_id: 'c', from: '2026-01-01', to: '2026-12-31' };
    await generalLedger(backend, period);
    expect(calls).toContain('general_ledger');
    await expect(generalLedger(backend, { ...period, contact_ids: ['x'] })).rejects.toThrow(
      /^schema_too_old_for: general_ledger\(\) by contact needs schema 0\.26\.0 \(ledger_by_contact\), and this database is at 0\.25\.0/,
    );
    await expect(subledger(backend, period)).rejects.toThrow(
      /^schema_too_old_for: subledger\(\) needs schema 0\.26\.0 \(subledger\)/,
    );
    expect(calls.filter((c) => c === 'general_ledger')).toHaveLength(1);
    expect(calls).not.toContain('subledger');
  });
});

describe('onSocle() on a database that does not say its version', () => {
  it('asks for everything, as this release always did, and asks again next time', async () => {
    const { inner, selects, calls } = recorder(new Error('permission denied for function ekwo_schema_version'));
    const backend = onSocle(inner, socle);
    await backend.select({ table: 'companies', columns: ['id', 'agent_posting'] });
    await backend.rpc('approve_document', { p_document_id: 'x' });
    // country-literal: `id` is the column of every table, not a country.
    expect(selects[0]?.columns).toEqual(['id', 'agent_posting']);
    expect(calls).toContain('approve_document');
    expect(calls.filter((c) => c === 'ekwo_schema_version').length).toBeGreaterThan(1);
    expect(await backend.schemaVersion()).toBeUndefined();
    expect(await backendSupports(backend, 'agent_posting')).toBe(true);
  });

  it('takes a backend that is not built by onSocle() to be at this release', async () => {
    const { inner } = recorder('0.19.0');
    expect(await backendSupports(inner, 'agent_posting')).toBe(true);
  });
});
