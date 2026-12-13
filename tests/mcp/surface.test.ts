/**
 * The protocol surface: what a client actually sees.
 *
 * A real MCP client is connected to the server over the in-memory transport,
 * so the tool list, the JSON Schemas, the resources and the prompts are the
 * ones the SDK serialises — not the zod objects this package holds. A schema
 * that fails to convert is a tool a model cannot call, and it fails here
 * rather than in somebody's Claude Desktop.
 */

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ENV, MODULE_TOOLSETS, SERVER_NAME, SERVER_VERSION, STATEMENT_IS, TAX_RETURN_IS, buildServer, effectOf, type Backend } from '../../packages/mcp/src/index.js';
import { freshDatabase, repoRoot } from '../helpers/db.js';
import { newCompany, type Fixture } from '../helpers/factory.js';
import { backendFor } from './helpers.js';

const READ_TOOLS = [
  'list_companies',
  'get_company',
  'list_accounts',
  'search_contacts',
  'suggest_duplicate_contacts',
  'contact_statement',
  'list_tax_certificates',
  'search_products',
  'list_documents',
  'get_document',
  'render_invoice_pdf',
  'list_bank_accounts',
  'list_bank_transactions',
  'get_preferences',
  'list_api_keys',
  'list_invitations',
  'list_shares',
  'trial_balance',
  'general_ledger',
  'journal_book',
  'suggest_line_contacts',
  'suggest_item_combinations',
  'matching_difference_options',
  'aged_balance',
  'owed_on_documents',
  'document_counts',
  'currency_revaluation',
  'subledger',
  'vat_return',
  'instalment_plan',
  'ec_sales_list',
  'portfolio_upcoming_filings',
  'portfolio_filings_touched_since',
  'portfolio_overview',
  'portfolio_lines',
  'list_statements',
  'financial_statement',
  'financial_analysis',
  'list_analytic_axes',
  'analytic_report',
  'generate_fec',
  'read_audit_log',
  'describe_pack',
  'status',
  'list_document_files',
];

const WRITE_TOOLS = [
  'create_contact',
  'set_contact_territory',
  'merge_contacts',
  'record_tax_certificate',
  'create_product',
  'pin_accounts',
  'update_product',
  'create_document',
  'update_document_lines',
  'attach_document_file',
  'post_document',
  'accept_document',
  'decline_document',
  'undo_document_answer',
  'cancel_document',
  'reverse_entry',
  'record_payment',
  'reconcile',
  'unreconcile',
  'set_line_contact',
  'set_line_product',
  'set_line_products',
  'set_document_analytics',
  'leave_line_unnamed',
  'undo_leave_line_unnamed',
  'reconcile_many',
  'reconcile_with_difference',
  'settle_from_statement',
  'create_bank_account',
  'update_bank_account',
  'create_bank_transaction',
  'import_bank_statement',
  'create_company',
  'update_company_profile',
  'set_number_prefix',
  'set_preferences',
  'invite_member',
  'create_api_key',
  'revoke_api_key',
  'revoke_invitation',
  'remove_member',
  'set_member_role',
  'share_document',
  'revoke_share',
  'lock_period',
  'opening_balance',
  'import_books',
  'set_closing_rate',
  'close_fiscal_year',
  'reopen_fiscal_year',
  'close_fiscal_year_finally',
];

let db: PGlite;
let fx: Fixture;
let backend: Backend;
let client: Client;

beforeAll(async () => {
  db = await freshDatabase();
  fx = await newCompany(db, { country: 'BE', name: 'Surface SRL' });
  backend = backendFor(db, fx.ownerId);

  const server = buildServer(backend);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
});

afterAll(async () => {
  await client.close();
  await db.close();
});

describe('what the server says it is', () => {
  it('names itself and its version in the handshake, and the version is the package', async () => {
    const info = client.getServerVersion();
    expect(info?.name).toBe(SERVER_NAME);
    expect(info?.version).toBe(SERVER_VERSION);

    // The constant is repeated in the source so a bundle carries it without a
    // manifest; this is what keeps the two from drifting at a release.
    const manifest = JSON.parse(
      await readFile(join(repoRoot, 'packages', 'mcp', 'package.json'), 'utf8'),
    ) as { name: string; version: string };
    expect(manifest.name).toBe(SERVER_NAME);
    expect(manifest.version).toBe(SERVER_VERSION);
  });

  it('says what it is in the only two fields the registry gives it', async () => {
    // The registry schema has no keywords, no tags and no categories: `title`
    // and `description`, a hundred characters each, are the whole of what
    // somebody searching it can match on. So they carry the words — accounting,
    // ledger, invoices, VAT, Supabase, Postgres — rather than the brand alone.
    const described = JSON.parse(
      await readFile(join(repoRoot, 'packages', 'mcp', 'server.json'), 'utf8'),
    ) as { title: string; description: string };
    for (const field of ['title', 'description'] as const) {
      expect(described[field].length, `${field} is longer than the registry allows`)
        .toBeLessThanOrEqual(100);
    }
    for (const word of ['accounting', 'invoices', 'VAT', 'Supabase']) {
      expect(`${described.title} ${described.description}`).toContain(word);
    }
    // The count of packs is a fact, and a fact left to age is a lie by
    // omission: it is read from the directory rather than written by hand.
    const packs = (await readdir(join(repoRoot, 'packs'), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory()).length;
    expect(described.description).toContain(`${packs} country packs`);
  });

  it('offers the hosted server to the registry, not only the package', async () => {
    // Somebody asking an assistant to set Ekwo up gets told there is no public
    // MCP server unless the registry lists one: the npm package is a command to
    // run, the remote is a URL to add. Without this block, the shortest way in
    // is invisible to the directory assistants read.
    const described = JSON.parse(
      await readFile(join(repoRoot, 'packages', 'mcp', 'server.json'), 'utf8'),
    ) as { remotes?: { type: string; url: string }[] };
    expect(described.remotes, 'server.json declares no remote').toBeDefined();
    expect(described.remotes).toHaveLength(1);
    const [remote] = described.remotes ?? [];
    expect(remote?.type).toBe('streamable-http');
    // The path matters: the server answers at /mcp, and a connector added
    // without it never reaches the handshake.
    expect(remote?.url).toBe('https://mcp.ekwo.ai/mcp');
  });

  it('is described to the MCP registry under the name and the version the package carries', async () => {
    // The registry proves ownership by reading `mcpName` out of the package on
    // npm, and lists the version `server.json` names. A release that bumps the
    // manifest and forgets this file publishes metadata for a package that
    // does not exist yet.
    const manifest = JSON.parse(
      await readFile(join(repoRoot, 'packages', 'mcp', 'package.json'), 'utf8'),
    ) as { name: string; version: string; mcpName: string };
    const described = JSON.parse(
      await readFile(join(repoRoot, 'packages', 'mcp', 'server.json'), 'utf8'),
    ) as {
      name: string;
      description: string;
      version: string;
      packages: { registryType: string; identifier: string; version: string; environmentVariables: { name: string }[] }[];
      remotes?: { type: string; url: string }[];
    };
    expect(described.name).toBe(manifest.mcpName);
    expect(described.version).toBe(manifest.version);
    expect(described.description.length).toBeLessThanOrEqual(100);
    expect(described.packages).toHaveLength(1);
    const [npm] = described.packages;
    expect(npm?.registryType).toBe('npm');
    expect(npm?.identifier).toBe(manifest.name);
    expect(npm?.version).toBe(manifest.version);
    // Every variable the server reads is declared, and none that it does not.
    expect(npm?.environmentVariables.map((variable) => variable.name).sort()).toEqual(Object.values(ENV).sort());
  });
});

describe('the tools a client is offered', () => {
  it('are the ones this release ships, and nothing else', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([...READ_TOOLS, ...WRITE_TOOLS].sort());
  });

  it('say which statement and which return they mean, in the words of the glossary', async () => {
    const { tools } = await client.listTools();
    const said = (name: string): string => tools.find((tool) => tool.name === name)?.description ?? '';
    for (const [name, sentence] of [
      ['list_statements', STATEMENT_IS.financial],
      ['financial_statement', STATEMENT_IS.financial],
      ['contact_statement', STATEMENT_IS.account],
      ['import_bank_statement', STATEMENT_IS.bank],
      ['settle_from_statement', STATEMENT_IS.bank],
      ['vat_return', TAX_RETURN_IS],
    ] as const) {
      expect(said(name), name).toContain(sentence);
    }
    const glossary = await readFile(join(repoRoot, 'docs', 'glossary.md'), 'utf8');
    for (const word of ['bank statement', 'financial statement', 'statement of account', 'tax return', 'form', 'filing']) {
      expect(glossary, word).toContain(`**${word}**`);
    }
    expect(await readFile(join(repoRoot, 'README.md'), 'utf8')).toContain('(docs/glossary.md)');
  });

  it('each carry a JSON Schema a model can fill in', async () => {
    const { tools } = await client.listTools();
    for (const tool of tools) {
      const schema = JSON.parse(JSON.stringify(tool.inputSchema)) as {
        type: string;
        properties?: Record<string, unknown>;
        required?: string[];
      };
      expect(schema.type, tool.name).toBe('object');
      expect(typeof schema.properties, tool.name).toBe('object');
      expect(tool.description?.length ?? 0, tool.name).toBeGreaterThan(80);
    }
  });

  it('say what a list holds that the screens leave out, and when it was cut', async () => {
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    const limitOf = (name: string): string =>
      String((byName.get(name)?.inputSchema as { properties: Record<string, { description?: string }> }).properties['limit']?.description);

    // The limit says the same thing on every list tool: what count is, and truncated.
    for (const name of ['list_accounts', 'search_contacts', 'list_documents', 'list_bank_transactions', 'read_audit_log']) {
      expect(limitOf(name), name).toContain('truncated is true when more rows match');
    }
    expect(limitOf('search_products')).toContain('truncated is true');

    expect(byName.get('list_documents')?.description).toContain('doc_types');
    expect(byName.get('list_documents')?.description).toContain('draft quotes and orders');
    expect(byName.get('search_contacts')?.description).toContain('include_merged: false');
    expect(byName.get('list_bank_transactions')?.description).toContain('include_inactive_accounts: false');
    expect(byName.get('vat_return')?.description).toContain('read live from the ledger');
    expect(byName.get('vat_return')?.description).toContain('filing carries it');
    expect(byName.get('general_ledger')?.description).toContain('truncated is true only when');
    expect(byName.get('journal_book')?.description).toContain('truncated is true only when');
  });

  it('say which of them only read, and which cannot be undone', async () => {
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((tool) => [tool.name, tool]));

    for (const name of READ_TOOLS) {
      expect(byName.get(name)?.annotations?.readOnlyHint, name).toBe(true);
    }
    for (const name of WRITE_TOOLS) {
      expect(byName.get(name)?.annotations?.readOnlyHint, name).toBe(false);
    }
    // The ones a model must ask about before calling.
    for (const name of [
      'post_document',
      'cancel_document',
      // An answer wins or loses the deal that carries the quote.
      'accept_document',
      'decline_document',
      'undo_document_answer',
      'reverse_entry',
      'lock_period',
      'opening_balance',
      'import_books',
      'close_fiscal_year',
      'reopen_fiscal_year',
      'close_fiscal_year_finally',
      // They reach outside the ledger: a machine key, a public link.
      'create_api_key',
      'share_document',
    ]) {
      expect(byName.get(name)?.annotations?.destructiveHint, name).toBe(true);
    }
  });

  it('each carry their title in the annotations, and every write says whether it destroys', async () => {
    // Connector directories read `annotations.title`, not the top-level
    // `title` the SDK takes, and list a tool without it by its machine name.
    // Every tool is checked, the modules' included — a module not installed
    // is not offered, so a server with all of them is the one to ask.
    const whole = buildServer(backend, { modules: MODULE_TOOLSETS.map((toolset) => toolset.code) });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const everything = new Client({ name: 'test-client', version: '0.0.0' });
    await Promise.all([everything.connect(clientTransport), whole.connect(serverTransport)]);
    try {
      const { tools } = await everything.listTools();
      expect(tools.length).toBeGreaterThan(READ_TOOLS.length + WRITE_TOOLS.length);
      for (const tool of tools) {
        expect(tool.annotations?.title, tool.name).toBe(tool.title);
        expect(tool.annotations?.title?.length ?? 0, tool.name).toBeGreaterThan(0);
        // Read, additive or destructive: packages/mcp/TOOL_DESIGN.md, § 4.
        expect(effectOf(tool.annotations), tool.name).toBeDefined();
        // § 2: a name a model can guess, within the protocol's length.
        expect(tool.name, tool.name).toMatch(/^[a-z][a-z0-9_]{0,63}$/);
      }
      const effect = (name: string) => effectOf(tools.find((candidate) => candidate.name === name)?.annotations);
      // A module's writes are not all destructive: a note or a card is added,
      // a file sent or an entry that may be booked is not.
      for (const name of ['crm_log_activity', 'crm_upsert_card', 'contracts_from_template', 'tax_record_computation']) {
        expect(effect(name), name).toBe('additive');
      }
      for (const name of ['contracts_issue_due', 'einvoicing_issue', 'einvoicing_fiscalise']) {
        expect(effect(name), name).toBe('destructive');
      }
      expect(tools.find((tool) => tool.name === 'einvoicing_issue')?.annotations?.openWorldHint).toBe(true);
      // The writes of the modules the directory looked at, by name.
      for (const name of ['fixed_assets_create', 'fixed_assets_dispose', 'fixed_assets_run_depreciation', 'budgets_upsert_lines']) {
        const tool = tools.find((candidate) => candidate.name === name);
        expect(tool?.annotations?.readOnlyHint, name).toBe(false);
        expect(tool?.annotations?.destructiveHint, name).toBe(true);
      }
    } finally {
      await everything.close();
    }
  });

  it('ask for a company on every write', async () => {
    const { tools } = await client.listTools();
    const needsCompany = [
      'create_contact',
      'create_product',
      'create_document',
      'record_payment',
      'create_bank_account',
      'update_bank_account',
      'create_bank_transaction',
      'import_bank_statement',
      'lock_period',
      'opening_balance',
      'import_books',
    ];
    for (const name of needsCompany) {
      const schema = tools.find((tool) => tool.name === name)?.inputSchema as {
        required?: string[];
      };
      expect(schema.required, name).toContain('company_id');
    }
  });
});

describe('calling a tool', () => {
  it('answers with JSON', async () => {
    const result = await client.callTool({ name: 'list_companies', arguments: {} });
    const content = result.content as { type: string; text: string }[];
    expect(content[0]?.type).toBe('text');
    const payload = JSON.parse(content[0]?.text ?? '{}') as { companies: { id: string }[] };
    expect(payload.companies.map((company) => company.id)).toEqual([fx.companyId]);
  });

  it('reports a refusal as a tool error, not as a broken connection', async () => {
    const result = await client.callTool({
      name: 'get_document',
      arguments: { document_id: '11111111-1111-4111-8111-111111111111' },
    });
    expect(result.isError).toBe(true);
    const content = result.content as { text: string }[];
    expect(content[0]?.text).toMatch(/not_found/);
  });

  it('refuses arguments that do not fit the schema', async () => {
    const result = await client.callTool({
      name: 'trial_balance',
      arguments: { company_id: fx.companyId, from: '15 June 2026', to: '2026-12-31' },
    });
    expect(result.isError).toBe(true);
  });
});

describe('resources and prompts', () => {
  it('offers the chart of accounts and the taxes as resources', async () => {
    const { resourceTemplates } = await client.listResourceTemplates();
    expect(resourceTemplates.map((template) => template.uriTemplate).sort()).toEqual([
      'ekwo://companies/{companyId}/chart',
      'ekwo://companies/{companyId}/taxes',
    ]);
  });

  it('reads the chart of accounts of a company', async () => {
    const result = await client.readResource({
      uri: `ekwo://companies/${fx.companyId}/chart`,
    });
    const first = result.contents[0] as { mimeType: string; text: string };
    expect(first.mimeType).toBe('application/json');
    const payload = JSON.parse(first.text) as { accounts: { code: string }[] };
    expect(payload.accounts.length).toBeGreaterThan(300);
    expect(payload.accounts.some((account) => account.code === '400000')).toBe(true);
  });

  it('reads the taxes with the postings that say where they land', async () => {
    const result = await client.readResource({
      uri: `ekwo://companies/${fx.companyId}/taxes`,
    });
    const first = result.contents[0] as { text: string };
    const payload = JSON.parse(first.text) as {
      taxes: {
        code: string;
        amount: string;
        tax_kind: string;
        recoverable: boolean;
        price_include: boolean;
        cash_basis: boolean;
        jurisdiction: string | null;
        postings: {
          posting_type: string;
          account_id: string | null;
          declaration_box: string | null;
          declaration_boxes: string[] | null;
        }[];
      }[];
    };
    const sale = payload.taxes.find((tax) => tax.code === 'BE-S-21');
    expect(sale?.amount).toBe('21.0000');
    expect(sale?.postings.some((posting) => posting.declaration_box === '54')).toBe(true);
    // And the whole list beside it, so a client reading a form that prints one
    // amount in two boxes does not report half of it.
    expect(sale?.postings.every((posting) => posting.declaration_boxes?.[0] === posting.declaration_box ||
      (posting.declaration_box === null && posting.declaration_boxes === null))).toBe(true);
    // What the tax is, not only how much: a client that has to choose one
    // should not be reading the code to find out.
    expect(sale).toMatchObject({
      tax_kind: 'vat',
      recoverable: true,
      price_include: false,
      cash_basis: false,
      jurisdiction: null,
    });

    // A partially deductible tax, with the posting that carries no account
    // because its share lands on the account of the document line.
    const car = payload.taxes.find((tax) => tax.code === 'BE-P-21-50-I');
    const onBase = car?.postings.filter((posting) => posting.posting_type === 'tax_on_base') ?? [];
    expect(onBase.length).toBeGreaterThan(0);
    for (const posting of onBase) expect(posting.account_id).toBeNull();
  });

  it('offers the two prompts, and they carry a checklist', async () => {
    const { prompts } = await client.listPrompts();
    expect(prompts.map((prompt) => prompt.name).sort()).toEqual([
      'close_month',
      'prepare_vat_return',
    ]);

    const close = await client.getPrompt({
      name: 'close_month',
      arguments: { company_id: fx.companyId, from: '2026-06-01', to: '2026-06-30' },
    });
    const text = (close.messages[0]?.content as { text: string }).text;
    expect(text).toContain(fx.companyId);
    expect(text).toContain('list_bank_transactions');
    expect(text).toContain('vat_return');

    const vat = await client.getPrompt({
      name: 'prepare_vat_return',
      arguments: { company_id: fx.companyId, from: '2026-04-01', to: '2026-06-30' },
    });
    expect((vat.messages[0]?.content as { text: string }).text).toContain('files nothing');
  });
});
