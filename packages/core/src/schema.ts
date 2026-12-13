/**
 * The schema version this package is written against.
 *
 * A country pack declares `schema_min` in its manifest, and for the same
 * reason a published npm package has to: the rows it reads and the functions
 * it calls are a contract with a version of the database, and installing a
 * newer client against an older database is the one upgrade order nobody
 * plans for. The number is declared in `package.json` under `ekwo.schemaMin`
 * and repeated here as a constant, so a bundler that never reads a manifest
 * still carries it; a test keeps the two equal.
 *
 * Forward only. A release of Ekwo is a tag carrying migrations, packs and
 * packages together; there is no "down" migration and there never will be,
 * because undoing a schema change on a database with a year of entries in it
 * is not a script, it is a restore.
 *
 * ## A floor, not the release number
 *
 * `SCHEMA_MIN` is the oldest schema this package still reads, and it is not
 * the version of the release that carries it. Until 0.21.0 the two moved
 * together, at every release: on 26 October 2026 a person invited to a project
 * at 0.19.0 was shown nothing but "Your project needs an update", for a
 * release whose migrations had added one column and two functions, none of
 * which the screens they were opening read.
 *
 * So the floor moves only when a migration is **breaking** for what this
 * package does on an older database: a table or a column renamed or dropped,
 * a function whose arguments or answer changed, a right taken away that a
 * call relied on. A migration that adds something is not a reason. What this
 * package reads or calls that is newer than the floor is named in
 * `SCHEMA_FEATURES` below, with the version that introduced it, and is asked
 * for only on a schema that has it (`supports()`): the column is left out of
 * the read, the older route is taken, or the call is refused by name with
 * `schema_too_old_for`, saying which version it needs.
 *
 * `tests/schema_floor.test.ts` is the proof of the number: it builds a
 * database from the migrations and seeds of the tag `v<SCHEMA_MIN>` and runs
 * the reads of this release against it. A change that stops reading a project
 * at the floor fails there, and the fix is either `SCHEMA_FEATURES` or a
 * higher floor — said in the changelog under **Changed**, with the migration
 * that made it necessary. `docs/releasing.md` carries the rule.
 */

/** The oldest schema `@ekwo-ai/core` reads. */
export const SCHEMA_MIN = '0.19.0';

/** `-1`, `0` or `1`, comparing two `major.minor.patch` versions numerically. */
export function compareSchemaVersions(left: string, right: string): number {
  const parse = (version: string): number[] =>
    version
      .trim()
      .split('.')
      .map((part) => Number.parseInt(part, 10));
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const one = a[index] ?? 0;
    const other = b[index] ?? 0;
    if (Number.isNaN(one) || Number.isNaN(other)) {
      throw new Error(`bad_schema_version: ${left} and ${right} are not both major.minor.patch`);
    }
    if (one !== other) return one < other ? -1 : 1;
  }
  return 0;
}

/** Whether a database at `installed` is new enough for a package needing `minimum`. */
export function schemaIsAtLeast(installed: string, minimum: string): boolean {
  return compareSchemaVersions(installed, minimum) >= 0;
}

/**
 * What a schema newer than the floor brought that a client reads or calls.
 *
 * One entry per thing a person can do or see, named after it, with the
 * version of the schema that introduced it and the objects it is made of:
 * the columns a read leaves out below that version (`table.column`), and the
 * functions a call needs. The objects are what `onSocle()` acts on — a read
 * of `companies` on a schema without `companies.agent_posting` simply does not
 * ask for the column, and a call of `approve_document()` there is refused by
 * name — so a feature listed here is never half there.
 *
 * A feature older than the floor has nothing left to say and is removed when
 * the floor passes it. Nothing is listed here on faith either:
 * `tests/schema_floor.test.ts` checks that every object below is missing at
 * the floor and present in this release.
 */
export const SCHEMA_FEATURES = {
  /**
   * The administration a declaration is paid to, named in the company's own
   * language where the pack gives its name in several
   * (`20261023160200_a_payee_is_named_in_the_company_language`).
   */
  tax_payee_name_i18n: {
    since: '0.20.0',
    columns: ['country_defaults.tax_payee_name_i18n'],
    functions: [],
  },
  /**
   * A draft and its lines written in one statement, so a line the database
   * refuses leaves nothing half done
   * (`20261023160600_a_draft_changes_its_lines_in_one_statement`). Below it,
   * the core writes a draft in two statements, as it did before.
   */
  documents_in_one_statement: {
    since: '0.21.0',
    columns: [],
    functions: ['create_document', 'replace_document_lines'],
  },
  /**
   * How an agent posts in a company — review, autopilot or review only — and
   * the approval of a draft by a person
   * (`20261023174709_an_agent_posts_in_the_mode_its_company_chose`). Below
   * it, nothing holds an agent's posting back, there is no setting to read
   * and no approval to give, and a machine key has no posting mode.
   */
  agent_posting: {
    since: '0.21.0',
    columns: ['companies.agent_posting', 'api_keys.posting_mode'],
    functions: ['approve_document', 'agent_posting_mode', 'document_version'],
  },
  /**
   * The words of an invoice the law of a country names, from its pack, over
   * the words of the layout (`20261029010000_a_pack_names_the_words_of_its_invoices`).
   * Below it, the PDF prints the words of the layout for its language.
   */
  invoice_labels_by_pack: {
    since: '0.25.0',
    columns: ['country_defaults.invoice_labels'],
    functions: [],
  },
  /**
   * Whether a company's sale invoices to a business print the late payment
   * mention of its country pack
   * (`20261029010100_a_late_payment_mention_is_the_companys_choice`). Below
   * it, there is no switch to read or to set, and the mention is printed as
   * the view of that schema decides.
   */
  late_payment_mention: {
    since: '0.25.0',
    columns: ['companies.invoice_late_payment_mention'],
    functions: [],
  },
  /**
   * The statement of account of a contact, read from the ledger by the
   * schema (`20261029010300_a_contact_has_a_statement`). Below it,
   * `contactStatement()` — the MCP server's `contact_statement` and
   * `ekwo contact statement` — is refused by name.
   */
  contact_statement: {
    since: '0.25.0',
    columns: [],
    functions: ['contact_statement'],
  },
  /**
   * A bank account created by the schema, its identifier read in the scheme
   * of the company's country
   * (`20261029010400_a_bank_account_is_created_by_its_function`). Below it,
   * the MCP server's `create_bank_account` is refused by name.
   */
  create_bank_account: {
    since: '0.25.0',
    columns: [],
    functions: ['create_bank_account'],
  },
  /**
   * The archive of a company read in pages, each a short request
   * (`20261029010500_an_archive_is_read_in_pages`, decision 0094). Below it,
   * `readCompanyArchive()` is refused by name; `export_company()` reads the
   * whole archive in one statement there, as it always did.
   */
  archive_in_pages: {
    since: '0.25.0',
    columns: [],
    functions: ['export_company_outline', 'export_company_page'],
  },
  /**
   * A control account read contact by contact: the balance brought forward,
   * the debits, the credits and the closing balance of each contact, and the
   * lines naming nobody apart
   * (`20261107100000_a_control_account_reads_contact_by_contact`). Below it,
   * `subledger()` — the MCP server's `subledger` — is refused by name.
   */
  subledger: {
    since: '0.26.0',
    columns: [],
    functions: ['subledger'],
  },
  /**
   * The lines of some contacts from `general_ledger()`, each with its own
   * balance carried forward and running balance — its argument
   * `p_contact_ids`, added by the same migration. It is an argument, not a
   * function or a column, so nothing here names an object: below it,
   * `generalLedger()` refuses `contact_ids` by name and still reads every
   * contact as before.
   */
  ledger_by_contact: {
    since: '0.26.0',
    columns: [],
    functions: [],
  },
  /**
   * How the accountants of a country name a declaration in a few words,
   * declared by the pack, and the names of each form in the answer of
   * `upcoming_filings()` and `portfolio_upcoming_filings()` — `report_name`
   * and `report_short_name` (`20261115100000_a_declaration_has_a_short_name`).
   * Below it, those two columns are absent and a screen names a form by its
   * code.
   */
  filing_short_name: {
    since: '0.26.0',
    columns: ['tax_report_templates.short_name'],
    functions: [],
  },
  /**
   * The profile of a bank account's CSV statements, kept on the account
   * (`20261108152128_a_bank_account_keeps_the_profile_of_its_csv_statements`).
   * Below it, a CSV is imported only with the profile its caller gives, which
   * is not kept, and `update_bank_account` is refused by name.
   */
  statement_profile: {
    since: '0.26.0',
    columns: ['bank_accounts.statement_profile'],
    functions: [],
  },
  /**
   * What customers and suppliers owe past their date, one row per company of
   * the caller's portfolio
   * (`20261115080000_the_portfolio_reads_what_is_overdue`). Below it,
   * `portfolio_overview()` — the MCP server's `portfolio_overview` — is
   * refused by name.
   */
  portfolio_overview: {
    since: '0.26.0',
    columns: [],
    functions: ['portfolio_overview'],
  },
  /**
   * The answer to a quote or an order — `accepted_at`, `accepted_by`,
   * `declined_at`, written by `accept_document()`, `decline_document()` and
   * `undo_document_answer()` — and its status derived by `quote_status()`,
   * read for a list through `quote_statuses()`
   * (`20261118144012_a_quote_carries_its_answer`). Below it, the columns are
   * absent from a read, a document carries no `quote_status`, and the three
   * calls are refused by name.
   */
  quote_answer: {
    since: '0.26.0',
    columns: ['documents.accepted_at', 'documents.accepted_by', 'documents.declined_at'],
    functions: ['accept_document', 'decline_document', 'undo_document_answer', 'quote_statuses'],
  },
  /**
   * The tax the source of a document states for a line — a supplier or a
   * billing system that rounds the tax line by line — kept within one unit of
   * the currency per line of Ekwo's computation, and what the totals, the
   * posting and the PDF read for its group
   * (`20261120100000_a_document_keeps_the_tax_its_source_states`, decision
   * 0099). Below it, the column is absent from a read and a line that states
   * its tax is refused by name.
   */
  stated_tax: {
    since: '0.28.0',
    columns: ['document_lines.stated_tax_amount'],
    functions: ['stated_tax_tolerance'],
  },
  /**
   * The certificates a buyer handed over, held on the contact, and the sale
   * under a tax that turns on one refused without one that covers it
   * (`20261121070200_a_buyer_certificate_is_held_on_the_contact`). Below it,
   * recording or listing a certificate is refused by name.
   */
  buyer_certificates: {
    since: '0.28.0',
    columns: ['contact_tax_certificates.reference'],
    functions: ['buyer_certificate_for'],
  },
  /**
   * Every account of the books as a scheme and a value: the account and the
   * bank of a contact, the bank of a company's account, the counterpart of a
   * statement line and the payee of a document (BT-84), each in a scheme of
   * `bank_identifier_schemes`, the IBAN and BIC columns mirrored with them
   * (`20261123203500_an_account_is_a_scheme_and_a_value`). Below it, the
   * pairs are absent from a read and the IBAN and BIC columns are all there
   * is; writing a pair is refused by name.
   */
  account_identifier_pairs: {
    since: '0.28.0',
    columns: [
      'contacts.account_scheme',
      'contacts.account_identifier',
      'contacts.bank_scheme',
      'contacts.bank_identifier',
      'bank_accounts.bank_scheme',
      'bank_accounts.bank_identifier',
      'bank_transactions.counterpart_account_scheme',
      'bank_transactions.counterpart_account_identifier',
      'documents.payee_account_scheme',
      'documents.payee_account_identifier',
      'document_header.payee_account_scheme',
      'document_header.payee_account_identifier',
      'document_header.payee_bank_scheme',
      'document_header.payee_bank_identifier',
      'bank_identifier_schemes.code',
    ],
    functions: ['bank_identifier_problem'],
  },
  /**
   * What is still open in a foreign currency, revalued at the close at the
   * rate the company records for the last day of the year — its own row of
   * `currency_rates`, the one that names it — and reversed the
   * next day (`20261126143200_open_currency_items_are_revalued_at_the_close`,
   * decision 0100). Below it, setting a closing rate and reading the
   * positions are refused by name, and a close revalues nothing.
   */
  currency_revaluation: {
    since: '0.28.0',
    columns: ['currency_rates.company_id'],
    functions: ['currency_revaluation'],
  },
  /**
   * The one reader of `currency_rates` for a figure: the company's own rate of
   * a day, otherwise the installation's rate on or before it, converted to the
   * company's currency (`20261126180000_a_rate_is_read_on_or_before_its_day`).
   * `create_document()` takes `exchange_rate` in its header from the same
   * migration. Below it, a document's rate given by hand is refused by name
   * rather than dropped, and no rate is proposed.
   */
  exchange_rate_on: {
    since: '0.28.0',
    columns: [],
    functions: ['exchange_rate_on'],
  },
  /**
   * The day the tax of a period is paid, where the pack names one apart from
   * the day the form is filed, and `payment_due_date` in the answer of
   * `upcoming_filings()` and `portfolio_upcoming_filings()`
   * (`20261127070000_a_declaration_says_when_its_tax_is_paid`). Below it,
   * that column is absent and a form has one day, `due_date`.
   */
  payment_deadline: {
    since: '0.28.0',
    columns: ['tax_report_templates.payment_rule'],
    functions: ['payment_deadline'],
  },
  /**
   * The product of an issued line that names none, given once, alone or pair
   * by pair (`20261204124528_an_issued_line_names_its_product_once`,
   * decision 0101). Below it, naming one is refused by name: the line keeps
   * every column, as it did.
   */
  line_product_naming: {
    since: '0.33.0',
    columns: [],
    functions: ['set_line_product', 'set_line_products'],
  },
  /**
   * The analytic split of every ledger line of a posted document that carries
   * one, in one call (`20261204124000_a_document_is_split_in_one_gesture`,
   * decision 0076). Below it, the call is refused by name; the ledger lines
   * are still split one by one, as before.
   */
  document_analytics: {
    since: '0.33.0',
    columns: [],
    functions: ['set_document_analytics'],
  },
  /**
   * What the invoices of a company are still owed, per side and currency, in
   * one read (`20261202163012_what_the_documents_still_owe`). Below it, the
   * call is refused by name; the list of documents still answers it.
   */
  owed_on_documents: {
    since: '0.32.0',
    columns: [],
    functions: ['owed_on_documents'],
  },
  /**
   * A key issued for a database login, which a BI tool connects as and holds
   * without presenting it (`api_keys.database_role`,
   * `20261207160216_reporting_views`, `docs/bi-tools.md`). Below it, the
   * column is left out of the list of keys and issuing a key for a login is
   * refused by name; every other key is issued as it was.
   */
  key_database_role: {
    since: '0.34.0',
    columns: ['api_keys.database_role'],
    functions: [],
  },
  /**
   * One line per company of the caller's portfolio, in one call
   * (`20261207201000_a_portfolio_line_is_read_at_once`). Below it,
   * `portfolio_lines()` — the MCP server's `portfolio_lines` — is refused by
   * name; `portfolio_overview` and `portfolio_upcoming_filings` still answer
   * their part of it.
   */
  portfolio_lines: {
    since: '0.34.0',
    columns: [],
    functions: ['portfolio_lines'],
  },
  /**
   * The documents of a company counted month by month by type and status,
   * and the customers invoiced in each month
   * (`20261212070000_documents_are_counted_by_month`). Below it,
   * `document_counts_by_month()` — the MCP server's `document_counts` — is
   * refused by name; the list of documents still answers it, counted by
   * whoever reads it.
   */
  document_counts: {
    since: '0.36.0',
    columns: [],
    functions: ['document_counts_by_month'],
  },
} as const satisfies Record<string, { since: string; columns: readonly string[]; functions: readonly string[] }>;

export type SchemaFeature = keyof typeof SCHEMA_FEATURES;

/**
 * Whether a database at `installed` has `feature`.
 *
 * A version that is unknown — no row came back, or one that is not
 * `major.minor.patch` — is answered `false`: a feature is offered on a schema
 * known to have it, never on a guess.
 */
export function supports(installed: string | null | undefined, feature: SchemaFeature): boolean {
  if (installed === null || installed === undefined || installed.trim().length === 0) return false;
  try {
    return schemaIsAtLeast(installed.trim(), SCHEMA_FEATURES[feature].since);
  } catch {
    return false;
  }
}

/**
 * The features of `SCHEMA_FEATURES` a database at `installed` lacks, in the
 * order they are declared: what a screen greys, and what `ekwo migrate` would
 * bring.
 */
export function missingFeatures(installed: string | null | undefined): SchemaFeature[] {
  return (Object.keys(SCHEMA_FEATURES) as SchemaFeature[]).filter((feature) => !supports(installed, feature));
}
