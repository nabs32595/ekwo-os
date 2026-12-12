# Ekwo OS — complete catalogue of APIs and tools

Every interface in this repository (v0.34.0), what each item does, and whether
the Malaysia-only rebuild needs it.

**How this was collected, so it can be trusted:**

- **MCP tools:** read from the running server, not from the docs. `buildServer()`
  was started with every module enabled and asked for `tools/list` over the
  in-memory transport. It returned **142 tools**:
  - 95 core tools (= 95 `register(` calls in `packages/mcp/src/server.ts`);
  - 47 module tools from `packages/mcp/src/tools/modules.ts`;
  - plus 2 loader tools, served only in on-demand mode.
- **CLI:** `help()` and `COMMANDS` from `packages/cli/src/cli.ts`, which lists
  44 commands, 2 of them aliases.
- **REST API:** the grants recorded in `packages/cli/assets/expected-objects.json`:
  - the functions the `authenticated` and `anon` roles may execute;
  - the tables and views of each schema.

Legend:

- **Effect** (from the MCP annotations):
  - **R** = read only;
  - **W** = writes, additive or reversible;
  - **D** = destructive or irreversible: ask the user first.
- **MY** (needed in the Malaysia rebuild?):
  - ✅ keep as it is;
  - ⚠️ keep, but adapt to Malaysia;
  - ❌ not needed for Malaysia.

---

## Part A — MCP tools (142)

The MCP server is `@ekwo-ai/mcp`, served over stdio or HTTP at `https://mcp.ekwo.ai/mcp`.
Each tool calls one SQL function or a query, under row level security.

### A1. Session and company (7)

| # | Tool | Effect | Use | CLI | MY |
|---|---|---|---|---|---|
| 1 | `status` | R | Schema version, who you are connected as, review or autopilot mode, which companies you can see. Run first when something looks wrong. | `ekwo status`, `whoami` | ✅ |
| 2 | `list_companies` | R | Companies you are a member of, with your role. Every other tool needs the `company_id`. | `ekwo company list` | ✅ |
| 3 | `get_company` | R | Financial years (open or closed), lock dates, journals, and the default accounts (receivable, payable, suspense, retained earnings). Read before booking anything. | `ekwo company show` | ✅ |
| 4 | `create_company` | W | New company on a country pack: chart, journals and taxes copied in, first financial year opened, caller becomes owner. Instance administrators only. | `ekwo company new` | ⚠️ always MY |
| 5 | `update_company_profile` | W | Names, address, identifiers, logo, invoice PDF style, numbering pattern, `agent_posting` (review or autopilot), late-payment mention. | — | ⚠️ add TIN, SST number, MSIC |
| 6 | `set_number_prefix` | W | Prefix a journal prints in its numbers (`INV` instead of `SAL`). | — | ✅ |
| 7 | `describe_pack` | R | Country packs installed: version, status, legal sources. | `ekwo pack …` | ❌ → replace with `describe_tax_rules` |

### A2. Members, access and preferences (12)

| # | Tool | Effect | Use | CLI | MY |
|---|---|---|---|---|---|
| 8 | `get_preferences` | R | Signed-in user's preferences: default company, language, timezone, date and number format. | — | ✅ |
| 9 | `set_preferences` | W | Change those preferences (only for yourself). | — | ✅ |
| 10 | `invite_member` | W | Invite an email with a role (viewer, client, accountant, owner) plus extra capabilities; returns a token once. | — | ✅ |
| 11 | `list_invitations` | R | Pending, expired, accepted and withdrawn invitations. | — | ✅ |
| 12 | `revoke_invitation` | D | Withdraw an unaccepted invitation. | — | ✅ |
| 13 | `remove_member` | D | Take someone out of a company. | — | ✅ |
| 14 | `set_member_role` | D | Change a member's role or capabilities. | — | ✅ |
| 15 | `create_api_key` | D | Machine key for one company: capabilities, expiry, posting mode (review or autopilot); secret shown once. | `ekwo key create` | ✅ |
| 16 | `list_api_keys` | R | Keys, their capabilities, posting mode, last use. | `ekwo key list` | ✅ |
| 17 | `revoke_api_key` | D | Kill a key for good. | — | ✅ |
| 18 | `read_audit_log` | R | Who changed what and when: configuration, members, and every change of state (post, cancel, lock…). | — | ✅ |
| 19 | `pin_accounts` | W | Add accounts to the "working chart" so `list_accounts` shows them. | — | ✅ |

### A3. Chart of accounts and taxes (1 tool + 2 resources)

| # | Tool | Effect | Use | CLI | MY |
|---|---|---|---|---|---|
| 20 | `list_accounts` | R | The accounts actually in use, filtered by code prefix, type or name. Used to pick a line's account. | — | ✅ |
| — | resource `ekwo://companies/{id}/chart` | R | The full chart of accounts as a resource. | — | ✅ |
| — | resource `ekwo://companies/{id}/taxes` | R | The tax codes and where each one posts. **The only way to list taxes over MCP: there is no `list_taxes` tool.** | — | ⚠️ add a `list_taxes` tool |

### A4. Contacts (customers and suppliers) (8)

| # | Tool | Effect | Use | CLI | MY |
|---|---|---|---|---|---|
| 21 | `search_contacts` | R | Find by name, type or tax number; `with_balance` also returns the balance and open items. Search before creating. | `ekwo contact list` | ✅ |
| 22 | `create_contact` | W | New customer or supplier: identifiers, address, payment terms, bank account, `client_ref` (repeat-safe). | `ekwo contact add` | ⚠️ TIN, BRN, NRIC, SST number |
| 23 | `suggest_duplicate_contacts` | R | Pairs that are probably one party, with which one to keep. | `ekwo contact duplicates` | ✅ |
| 24 | `merge_contacts` | D | Merge a duplicate: everything that named it, posted lines included, moves to the kept contact. | `ekwo contact merge` | ✅ |
| 25 | `contact_statement` | R | Statement of account: balance brought forward, every line, running balance, open items. | `ekwo contact statement` | ✅ |
| 26 | `set_contact_territory` | W | State or province below the country (US-CA), for taxes that depend on it. | `ekwo contact territory` | ❌ SST is federal (keep the state only as an address field for MyInvois) |
| 27 | `record_tax_certificate` | W | A certificate the buyer handed over (resale or exemption) that a tax requires before posting. | `ekwo contact certificate add` | ⚠️ for the CJ(P) raw-material exemption |
| 28 | `list_tax_certificates` | R | Those certificates. | `ekwo contact certificate list` | ⚠️ |

### A5. Products (3)

| # | Tool | Effect | Use | CLI | MY |
|---|---|---|---|---|---|
| 29 | `search_products` | R | Catalogue: price, unit, account and tax per product. | — | ✅ |
| 30 | `create_product` | W | Add a product with its default sale and purchase account and tax. | — | ⚠️ add MyInvois classification code |
| 31 | `update_product` | W | Change or retire a product (posted invoices keep their old values). | — | ✅ |

### A6. Documents: invoices, bills, quotes, credit notes (13)

| # | Tool | Effect | Use | CLI | MY |
|---|---|---|---|---|---|
| 32 | `list_documents` | R | Filter by type, state, payment state, contact, dates, number, unpaid. | `ekwo doc list` | ✅ |
| 33 | `get_document` | R | One document: lines, accounts, taxes, legal mentions, and the ledger entry once posted. | `ekwo doc show` | ✅ |
| 34 | `create_document` | W | Draft invoice, credit note, quote or purchase; the database computes the totals. | `ekwo doc new`, `doc line add` | ✅ |
| 35 | `update_document_lines` | D | Replace all lines of a draft. | — | ✅ |
| 36 | `post_document` | D | **Book it**: base, tax and counterpart lines, numbered. `dry_run` previews the entry. In review mode it is refused until a human approves. | `ekwo post [--dry-run]`, `ekwo doc approve` | ✅ core |
| 37 | `cancel_document` | D | Undo a posted invoice: back to draft where allowed, otherwise a credit note. | `ekwo cancel [--credit]` | ⚠️ MY rule: credit note once validated by MyInvois |
| 38 | `accept_document` | D | Record that a quote or order was accepted (by whom, when). Nothing is booked. | `ekwo doc accept` | ✅ |
| 39 | `decline_document` | D | Record that it was declined. | `ekwo doc decline` | ✅ |
| 40 | `undo_document_answer` | D | Take back that answer (reopens the CRM deal). | `ekwo doc answer undo` | ✅ |
| 41 | `attach_document_file` | W | Record where the source file (supplier PDF, receipt) is stored, with its checksum. | `ekwo doc attach` | ✅ |
| 42 | `list_document_files` | R | Files recorded on a document. | `ekwo doc files` | ✅ |
| 43 | `render_invoice_pdf` | R | PDF of a sale invoice or credit note: logo, lines, tax summary, amount due, legal mentions; optional Factur-X. | `ekwo doc pdf` | ⚠️ add the MyInvois QR, UIN, validation time (Factur-X ❌) |
| 44 | `share_document` | D | Public link a customer opens without an account; token shown once. | — | ✅ |

| # | Tool | Effect | Use | CLI | MY |
|---|---|---|---|---|---|
| 45 | `list_shares` | R | Published links and their view counts. | — | ✅ |
| 46 | `revoke_share` | D | Kill a link. | — | ✅ |

### A7. Ledger lines, matching and corrections (14)

| # | Tool | Effect | Use | CLI | MY |
|---|---|---|---|---|---|
| 47 | `reverse_entry` | D | Mirror entry that undoes a posted entry, matched against it. | `ekwo reverse` | ✅ |
| 48 | `record_payment` | D | Money in or out: books bank against the customer or supplier, matches the oldest open invoices. | `ekwo payment record` | ⚠️ DuitNow, FPX |
| 49 | `reconcile` | W | Match one debit line with one credit line, for an amount. | — | ✅ |
| 50 | `unreconcile` | D | Undo a match. | — | ✅ |
| 51 | `reconcile_many` | W | Match several lines that net to zero exactly (one payment to many invoices). | `ekwo line match` | ✅ |
| 52 | `reconcile_with_difference` | D | Match lines that differ by a small amount, and book the difference (rounding, exchange). | `ekwo line match --difference` | ✅ |
| 53 | `matching_difference_options` | R | The allowed tolerance and the difference reasons, with their accounts. | `ekwo line differences list` | ✅ |
| 54 | `suggest_item_combinations` | R | Which open lines of one counterparty settle each other (pairs, sums to the cent). | `ekwo line combinations suggest` | ✅ |
| 55 | `suggest_line_contacts` | R | For open receivable or payable lines with no contact: likely contacts, with a score and the evidence. | `ekwo line contacts suggest` | ✅ |
| 56 | `set_line_contact` | W | Name the contact of such a line, once; learns the label for next time. | `ekwo line contact set` | ✅ |
| 57 | `leave_line_unnamed` | W | Mark a line as having no contact on purpose, with a reason. | `ekwo line unnamed leave` | ✅ |
| 58 | `undo_leave_line_unnamed` | W | Undo that. | `ekwo line unnamed undo` | ✅ |
| 59 | `set_line_product` | W | Name the product of an issued invoice line that has none. | — | ✅ |
| 60 | `set_line_products` | W | The same, for many lines in one call. | — | ✅ |

### A8. Bank (6)

| # | Tool | Effect | Use | CLI | MY |
|---|---|---|---|---|---|
| 61 | `create_bank_account` | W | Register a bank account (identifier in the country's scheme), linked to its journal and ledger account. | — | ⚠️ MY account number plus bank code |
| 62 | `list_bank_accounts` | R | Bank accounts, journals, and the saved CSV profile. | `ekwo bank list` | ✅ |
| 63 | `update_bank_account` | W | Save or clear the CSV statement profile (columns, date format). | `ekwo bank profile` | ✅ Maybank, CIMB… CSV |
| 64 | `import_bank_statement` | W | Import a statement: `camt.053`, `coda`, `cfonb120`, `csv`. | `ekwo import camt.053\|coda\|cfonb120\|csv` | ⚠️ CSV and camt.053 only; add MT940 |
| 65 | `create_bank_transaction` | W | Enter one statement line by hand. | — | ✅ |
| 66 | `list_bank_transactions` | R | Statement lines; pending by default. | — | ✅ |
| 67 | `settle_from_statement` | D | Book a statement line as the payment it is, match it to invoices, and book fees in the same entry. | `ekwo match` | ✅ |

### A9. Reports (15)

| # | Tool | Effect | Use | CLI | MY |
|---|---|---|---|---|---|
| 68 | `trial_balance` | R | Opening, debit, credit and closing balance per account. | `ekwo balance` | ✅ |
| 69 | `general_ledger` | R | Every posted line of an account, with running balance. | `ekwo ledger` | ✅ |
| 70 | `journal_book` | R | Every line of a journal, in book order, with totals. | `ekwo journal` | ✅ |
| 71 | `subledger` | R | Receivable and payable accounts broken down by contact. | — | ✅ |
| 72 | `aged_balance` | R | Receivables or payables by days overdue (from unmatched lines). | `ekwo aged` | ✅ |
| 73 | `owed_on_documents` | R | Unpaid invoices, totals per side and currency, overdue part. | — | ✅ |
| 74 | `list_statements` | R | Balance sheet and income statement schemes available. | `ekwo statement` | ✅ |
| 75 | `financial_statement` | R | Balance sheet or income statement for a period, line by line. | `ekwo statement <code>` | ✅ MFRS/MPERS layout |
| 76 | `financial_analysis` | R | Ratios and aggregates: revenue, margins, cash, days of sales and purchases, runway. | — | ✅ |
| 77 | `list_analytic_axes` | R | Cost centres, projects, sites, and their values. | `ekwo analytic axes` | ✅ |
| 78 | `analytic_report` | R | Result per project, cost centre or site. | `ekwo analytic report` | ✅ |
| 79 | `set_document_analytics` | W | Split a posted document across analytic values. | — | ✅ |
| 80 | `currency_revaluation` | R | Open foreign-currency items at a closing date, and the revaluation needed. | — | ✅ |
| 81 | `generate_fec` | R | French FEC audit file. | — | ❌ |
| 82 | `portfolio_overview` | R | Across all your companies: overdue receivables and payables. | — | ✅ for accounting firms |

### A10. Portfolio, for accounting firms (3)

| # | Tool | Effect | Use | MY |
|---|---|---|---|---|
| 83 | `portfolio_lines` | R | One row per company: drafts waiting, bank lines to match, last activity, current year. | ✅ |
| 84 | `portfolio_upcoming_filings` | R | Returns falling due, across companies. | ✅ SST-02 due dates |
| 85 | `portfolio_filings_touched_since` | R | Filed periods that later received entries (figures now differ). | ✅ |

### A11. Tax returns (3)

| # | Tool | Effect | Use | CLI | MY |
|---|---|---|---|---|---|
| 86 | `vat_return` | R | The return's boxes for a period, summed from the ledger lines. Freezing it (`prepare_filing`) is a SQL function with no MCP tool. | `ekwo vat` | ⚠️ rename to `sst02_return`; add `sst02a` |
| 87 | `instalment_plan` | R | VAT instalments a scheme requires. | `ekwo status` | ❌ SST has no instalments |
| 88 | `ec_sales_list` | R | EU recapitulative statement. | `ekwo ecsl` | ❌ |

### A12. Periods and closing (7)

| # | Tool | Effect | Use | CLI | MY |
|---|---|---|---|---|---|
| 89 | `lock_period` | D | Move the accounting lock date and/or the tax lock date. | `ekwo close month` / `reopen month` | ✅ |
| 90 | `set_closing_rate` | W | Year-end exchange rate for a currency. | `ekwo close rate` | ✅ BNM rates |
| 91 | `close_fiscal_year` | D | Revalue foreign currency, close income and expense to retained earnings. | `ekwo close year` | ✅ |
| 92 | `reopen_fiscal_year` | D | Undo an ordinary close (reverses the closing entries). | `ekwo reopen year` | ✅ |
| 93 | `close_fiscal_year_finally` | D | Freeze a closed year forever. | `ekwo close year --final` | ✅ |
| 94 | `opening_balance` | D | Turn a previous system's trial balance into the opening entry (plus open items). | `ekwo import trial-balance` | ✅ |
| 95 | `import_books` | D | Take over books from another system (FEC, XAF, journal items, trial balance, or the export of Odoo, Xero, QuickBooks Online, Pennylane, Sage 50, Exact). `dry_run` first. | `ekwo import <source>` | ⚠️ add the export formats Malaysian accounting packages use (none are named here yet) |

### A13. Module: fixed assets (5)

| # | Tool | Effect | Use | MY |
|---|---|---|---|---|
| 96 | `fixed_assets_list` | R | Asset register at a date: cost, depreciation to date, net book value. | ✅ |
| 97 | `fixed_assets_create` | D | New asset with its depreciation schedule (category from the pack, or given). | ⚠️ the MY pack has no categories |
| 98 | `fixed_assets_schedule` | R | Planned depreciation, period by period. | ✅ |
| 99 | `fixed_assets_run_depreciation` | D | Book every period due up to a date; safe to repeat. | ✅ |
| 100 | `fixed_assets_dispose` | D | Dispose of an asset: clear it, book the proceeds, gain or loss. | ✅ (capital allowances: new work) |

### A14. Module: budgets (3)

| # | Tool | Effect | Use | MY |
|---|---|---|---|---|
| 101 | `budgets_list` | R | Budgets per financial year. | ✅ |
| 102 | `budgets_upsert_lines` | D | Budget amounts per account and period. | ✅ |
| 103 | `budgets_variance` | R | Budget against actual. | ✅ |

### A15. Module: e-invoicing (8)

| # | Tool | Effect | Use | MY |
|---|---|---|---|---|
| 104 | `einvoicing_validate` | R | Write the e-invoice of a posted sale in the country's format and list the rules it breaks. Sends nothing. | ✅ MyInvois UBL |
| 105 | `einvoicing_issue` | D | Write and keep it, and send it with `send`. | ⚠️ add signing and the LHDN submission |
| 106 | `einvoicing_status` | W | Everything known about one document's e-invoice: issued, sent, answers. | ✅ |
| 107 | `einvoicing_list` | R | All sendings, latest first. | ✅ |
| 108 | `einvoicing_clearance` | W | Record a clearance step: submitted, validated (UIN, time, QR link), rejected, cancelled, with the 72-hour window. | ✅ **core of MyInvois** |
| 109 | `einvoicing_fiscalise` | D | Chained fiscal record (Spain, Verifactu). | ❌ |
| 110 | `einvoicing_fiscalisation_status` | R | State of those chains. | ❌ (but its threshold check by turnover is useful) |
| 111 | `einvoicing_report` | R | Periodic e-reporting file (France). | ❌ (MY's consolidated B2C invoice is different: new tool) |

### A16. Module: corporate income tax (8)

| # | Tool | Effect | Use | MY |
|---|---|---|---|---|
| 112 | `tax_estimate` | R | Corporate tax of a year from the ledger: adjustments, losses, rates. | later (no MY rules yet: Form C, CP204) |
| 113 | `tax_parameters` | R | Facts the company must declare (SME status…). | later |
| 114 | `tax_declare_parameter` | W | Answer one. | later |
| 115 | `tax_adjustments` | R | Add-back and deduction rules. | later |
| 116 | `tax_declare_adjustment` | W | Map an account or amount to a rule. | later |
| 117 | `tax_losses` | R | Losses carried forward. | later |
| 118 | `tax_record_computation` | W | Save an estimate. | later |
| 119 | `tax_computations` | R | Saved computations. | later |

### A17. Module: CRM (15)

| # | Tool | Effect | Use | MY |
|---|---|---|---|---|
| 120 | `crm_search` | R | Search contact cards: status, segment, stage, owner, activity. | ✅ |
| 121 | `crm_card` | R | Everything on one contact. | ✅ |
| 122 | `crm_contact_vcard` | R | Contact as a vCard. | ✅ |
| 123 | `crm_segments` | R | Segment tree with member counts. | ✅ |
| 124 | `crm_board` | R | Pipeline board: stages, deals, totals. | ✅ |
| 125 | `crm_deal_of_document` | R | The deal a document belongs to. | ✅ |
| 126 | `crm_timeline` | R | Activities of a contact or a deal. | ✅ |
| 127 | `crm_upsert_card` | W | Create or patch a card (status, priority, owner, tags). | ✅ |
| 128 | `crm_log_activity` | W | Log a note, email, call, meeting or message (by contact, or by email address). | ✅ |
| 129 | `crm_join_segment` | W | Add a contact to a segment. | ✅ |
| 130 | `crm_leave_segment` | W | Remove it. | ✅ |
| 131 | `crm_open_deal` | W | Open a deal in a pipeline. | ✅ |
| 132 | `crm_move_deal` | W | Move a deal to another stage (won makes the party a customer). | ✅ |
| 133 | `crm_attach_document` | W | Attach a quote to a deal (accepted wins it, declined loses it). | ✅ |
| 134 | `crm_detach_document` | D | Detach it. | ✅ |

### A18. Module: contracts (8)

| # | Tool | Effect | Use | MY |
|---|---|---|---|---|
| 135 | `contracts_list` | R | Contracts by state, side, party; templates. | ✅ |
| 136 | `contracts_card` | R | One contract: schedules, amendments, issued invoices, deadlines. | ✅ |
| 137 | `contracts_upsert` | W | Create or patch a contract. | ✅ |
| 138 | `contracts_schedule` | W | A recurring billing line (frequency, price, tax, auto-post). | ✅ |
| 139 | `contracts_issue_due` | D | Issue every due period as draft invoices. | ✅ |
| 140 | `contracts_deadlines` | R | Notice, renewal, end, next issue, indexation dates. | ✅ |
| 141 | `contracts_amend` | W | Record an amendment, effective from a date. | ✅ |
| 142 | `contracts_from_template` | W | Draft contract from a template. | ✅ |

### A19. Loader tools and prompts

| Item | Use |
|---|---|
| `search_tools` (on-demand mode only) | Find tools by keyword, so a model does not load all 142 tools at once. |
| `load_tools` (on-demand mode only) | Load the tools it found. |
| prompt `close_month` | Checklist for closing a month. |
| prompt `prepare_vat_return` | Checklist for preparing the return. |
| prompt `tax_review_year` | Corporate-tax year review. |
| prompt `crm_morning_review` | Daily CRM review. |

**Totals: 142 tools** (counted from the server's own annotations).

| | Core | Modules | All |
|---|---|---|---|
| Read (R) | 44 | 23 | **67** |
| Write (W) | 26 | 16 | **42** |
| Destructive (D) | 25 | 8 | **33** |

**For Malaysia:** 126 to keep (✅ or ⚠️), 8 corporate-tax tools that are later
work, and 8 to drop (❌):

- `describe_pack`, `set_contact_territory`, `generate_fec`, `instalment_plan`, `ec_sales_list`;
- `einvoicing_fiscalise`, `einvoicing_fiscalisation_status`, `einvoicing_report`.

---

## Part B — the CLI (`ekwo`, npm package `ekwo-os`)

44 commands. Each verb that keeps books calls the same SQL function as the
MCP tool. Common flags:

- `--json` (machine-readable output), `--yes`, `--ref` (repeat-safe), `--stdin`
  (the MCP tool's JSON as input), `--dry-run`.
- Exit codes: `0` done, `1` failed, `2` usage error, `3` the database refused.

### B1. Install and operate (not part of your API: these are ops commands)

| Command | Subcommands | Use | MY |
|---|---|---|---|
| `init` | flags: `--country --company --no-company --admin-email --fiscal-year --vat-period --demo …` | Apply schema and seeds, create the first admin and company. | ❌ → your deploy script |
| `migrate` | — | Apply new migrations. | ❌ → MongoDB migrations |
| `status` | — | Schema version, instance, admins, companies. | ✅ as a health endpoint |
| `doctor` | — | Check row level security, pending migrations, orphan memberships, statements. | ⚠️ → invariant check job |
| `module` | `list`, `migrate`, `enable <code>`, `disable <code>` | Turn modules on or off per company. | ✅ feature flags |
| `pack` | `build`, `check`, `list`, `status`, `upgrade <company>` | Compile or upgrade country packs. | ❌ |
| `register` / `unregister` | — | Opt in to release emails. | ❌ |
| `demo` | — | Load the fictional sample company. | ⚠️ a MY demo company |
| `rates` | `fetch [--source ecb] [--date]` | Fetch exchange rates daily. | ⚠️ the source becomes BNM |
| `mcp` | `[--autopilot\|--review]` | Start the MCP server over stdio. | ✅ |
| `proof` | `stamp`, `upgrade`, `verify` | Timestamp a filed file's hash on Bitcoin (OpenTimestamps). | optional |
| `peppol` | `validate <file>`, `lookup <participant>` | Validate a UBL file, look up a Peppol participant. | ❌ (MyInvois instead) |

### B2. Identity

| Command | Use |
|---|---|
| `login` / `logout` | Sign in as a person; the session is kept locally. |
| `use "<company>"` | Pick the company. |
| `whoami` | You, your companies, your rights. |
| `key list` / `key create <name> --capability … [--autopilot]` | Machine keys. |
| `company new\|list\|show\|agent-posting [review\|autopilot\|review_only]\|export <co> --out\|import <dir>` | Companies; agent posting mode; **export or import a whole company as an archive**. |

### B3. Bookkeeping

| Command | Subcommands and flags | Same as MCP |
|---|---|---|
| `contact` | `add <name>`, `list [--query --balance --at]`, `duplicates`, `merge <keep> <absorb>`, `statement <name> [--from --to]`, `territory <name> <code>\|--clear`, `certificate add\|list` | A4 |
| `doc` (aliases `invoice`, `document`) | `new --type --contact --line "name=,price=,qty=,account=,tax=,product=,unit=,discount=,attr.x=" --currency --rate --ref`, `line add`, `list`, `show`, `pdf [--factur-x --out --page-size --labels]`, `approve`, `accept [--by --at]`, `decline`, `answer undo`, `attach <doc> <path> [--file]`, `files` | A6 |
| `post` | `<doc> [--dry-run]` | `post_document` |
| `cancel` | `<doc> [--credit --date]` | `cancel_document` |
| `reverse` | `<entry> [--date]` | `reverse_entry` |
| `line` | `contacts suggest`, `contact set`, `unnamed leave\|undo`, `combinations suggest`, `match <line>… [--difference]`, `differences list` | A7 |
| `bank` | `list [--all]`, `profile <account> [file.json\|--clear]` | A8 |
| `payment` | `record --doc --amount --date --bank-account` | `record_payment` |
| `match` | `<bank tx> <doc>… [--amount …] [--extra "account=,amount=,tax="]` | `settle_from_statement` |
| `import` | sources: `trial-balance`, `fec`, `journal-items`, `journal-report`, `transaction-journal`, `xaf`, named exports (odoo, xero, quickbooks-online, pennylane, sage-50, exact-online); statements: `camt.053`, `coda`, `cfonb120`, `csv`. Flags: `--dry-run --save-mapping --mapping --accept-suggestions --open-years --opening-date --open-items --keep-numbers --encoding --date-order --csv-profile --opening --closing` | `import_books`, `import_bank_statement`, `opening_balance` |
| `analytic` | `axes`, `report --axis` | A9 |

### B4. Reports and closing

| Command | Same as MCP |
|---|---|
| `balance [--from --to]` | `trial_balance` |
| `ledger [<account>]` | `general_ledger` |
| `journal [<journal>]` | `journal_book` |
| `aged [--receivable\|--payable] [--at]` | `aged_balance` |
| `vat --from --to [--form]` | `vat_return` |
| `ecsl --from --to` | `ec_sales_list` ❌ |
| `statement [<code>]` | `list_statements`, `financial_statement` |
| `close month <YYYY-MM>`, `close year <name> [--final]`, `close rate <cur> <rate> --on` | `lock_period`, `close_fiscal_year(_finally)`, `set_closing_rate` |
| `reopen month\|year` | `lock_period`, `reopen_fiscal_year` |

### B5. Modules

| Command | Subcommands | Same as MCP |
|---|---|---|
| `einvoice` | `validate`, `issue [--send --to]`, `status [--refresh]`, `list`, `fiscalise` ❌, `fiscalisation` ❌, `report` ❌, `clearance <doc> submitted\|validated\|rejected\|cancelled [--identifier --validated-at --detail --environment --reason --by --reference]` | A15 |
| `crm` | `search`, `card`, `card set`, `vcard`, `segments`, `board`, `timeline`, `log`, `join`, `leave`, `deal open\|move\|attach\|detach\|of` | A17 |
| `contracts` | `list`, `card`, `set`, `schedule`, `issue --on`, `deadlines`, `amend`, `from-template` | A18 |

The fixed-assets, budgets and corporate-tax modules have **no CLI commands**;
they are reached only through MCP and the REST API.

---

## Part C — the REST API (generated by Supabase PostgREST from the schema)

There is no hand-written REST server. Supabase exposes:

- `GET/POST/PATCH/DELETE /rest/v1/<table or view>` for every table and view in
  the exposed schemas, filtered by row level security;
- `POST /rest/v1/rpc/<function>` for every function the caller's role may execute.

The numbers:

| Schema | Tables | Views | Functions callable by `authenticated` | By `anon` |
|---|---|---|---|---|
| core (`public`) | 84 | 15 | 296 of 414 | 17 |
| `fixed_assets` | 5 | 0 | 17 | 0 |
| `budgets` | 2 | 1 | 3 | 0 |
| `consolidation` | 3 | 0 | 11 | 0 |
| `contracts` | 5 | 1 | 15 | 0 |
| `crm` | 9 | 0 | 28 | 0 |
| `einvoicing` | 6 | 0 | 16 | 0 |
| `tax` | 15 | 0 | 16 | 0 |

Many of the 296 callable functions are internal helpers. They are executable
only because policies call them; they are not business operations. Below,
the **business RPCs** (the real API) are separated from the helpers.

### C1. Business RPCs, core (the functions behind the MCP tools)

**Companies and access**

| RPC | Use |
|---|---|
| `create_company`, `delete_company`, `archive_company`, `unarchive_company` | Company lifecycle. |
| `install_country_template` ❌ | Copy a country pack into a company. |
| `invite_member`, `accept_invitation`, `revoke_invitation`, `remove_member`, `set_member_role`, `company_members_list` | Members. |
| `create_api_key`, `revoke_api_key`, `use_api_key`, `current_api_key` | Machine keys. |
| `set_preferences`, `preferred_languages` | User preferences. |
| `enable_module`, `disable_module`, `module_settings` | Modules. |
| `init_instance`, `claim_instance_admin`, `register_instance`, `unregister_instance`, `share_instance`, `unshare_instance`, `instance_sharing` | Instance administration. |
| `export_company`, `export_company_archive`, `export_company_manifest`, `export_company_page`, `export_company_table(s)`, `export_company_outline`, `import_company`, `company_archive_*` (9 functions) | Export or import a whole company. |

**Contacts and products**

| RPC | Use |
|---|---|
| `confirm_contact` | Confirm a contact suggestion. |
| `merge_contacts` | Merge a duplicate. |
| `suggest_duplicate_contacts`, `suggest_contacts`, `contact_candidates(_of)` | Duplicate and contact suggestions. |
| `learn_contact_patterns` | Remember labels for next time. |
| `contact_statement` | Statement of account. |
| `buyer_certificate_for` | Certificate check. |
| `product_report` | Sales per product. |

**Documents**

| RPC | Use |
|---|---|
| `create_document` | Draft. |
| `replace_document_lines` | Replace all lines of a draft. |
| `approve_document` | Human approval for agent posting. |
| `post_document` | Book it. |
| `rehearse_post_document` | Dry run. |
| `cancel_document` | Cancel. |
| `unpost_document`, `unpost_refusal` | Back to draft. |
| `receive_purchase_document` | Record a received purchase. |
| `accept_document`, `decline_document`, `undo_document_answer` | The answer to a quote or order. |
| `quote_status(es)` | Quote status. |
| `document_version` | Version of a draft. |
| `share_document`, `revoke_share` | Public links. |
| `shared_document` (**anon**) | Read a shared document. |
| `set_document_analytics`, `set_line_product(s)` | Analytics, products on lines. |

**Ledger and matching**

| RPC | Use |
|---|---|
| `post_entry`, `post_module_entry` | Manual or module entries. |
| `reverse_entry` | Reverse an entry. |
| `opening_balance` | Opening entry. |
| `post_payment` | Record a payment. |
| `reconcile`, `reconcile_many`, `reconcile_with_difference`, `reconcile_batch` | Match lines. |
| `unreconcile`, `unreconcile_batch` | Undo matches. |
| `match_lines`, `match_reversal`, `auto_settle` | Matching helpers. |
| `suggest_matches`, `suggest_sure_pairs`, `suggest_combination`, `suggest_item_combinations` | Matching suggestions. |
| `suggest_line_contacts`, `set_line_contact`, `leave_line_unnamed`, `undo_leave_line_unnamed` | Contacts on lines. |
| `open_items`, `matchable_lines` | Open items. |

**Bank**

| RPC | Use |
|---|---|
| `create_bank_account` | Register a bank account. |
| `import_bank_statement` | Import a statement. |
| `settle_from_statement` | Settle a statement line. |
| `bank_statement_movement` | Statement movement. |
| `read_bank_account_identifier` | Read an account identifier. |

**Reports**

| RPC | Use |
|---|---|
| `trial_balance`, `general_ledger`, `journal_book`, `journal_totals`, `subledger` | Ledger reports. |
| `aged_balance`, `owed_on_documents` | Receivables and payables. |
| `financial_statement(_of_kind)`, `available_statements`, `statement_figures` | Financial statements. |
| `financial_analysis(_by_month, _of_periods)` | Financial analysis. |
| `analytic_report` | Analytics. |
| `currency_revaluation` | Foreign-currency revaluation. |
| `fec_lines` ❌ | French FEC. |
| `portfolio_overview`, `portfolio_lines`, `portfolio_upcoming_filings`, `portfolio_filings_touched_since` | Portfolio. |
| `usage_figures` | Usage figures. |

**Tax and filing**

| RPC | Use |
|---|---|
| `vat_return` | Compute the return. |
| `prepare_filing` | **Freeze it.** |
| `file_filing` | Mark it filed. |
| `record_filing_outcome`, `record_filing_files` | Record the result and files. |
| `settle_filing` | Book the payment of the tax. |
| `reopen_filing`, `supersede_filing` | Reopen or supersede a filing. |
| `lock_filed_period` | Lock the filed period. |
| `filing_drift` | Entries posted after filing. |
| `filing_deadline`, `upcoming_filings`, `filings_touched_since` | Deadlines. |
| `instalment_plan` ❌, `ec_sales_list` ❌, `turnover_tax_return` ❌, `post_turnover_tax` ❌, `settle_cash_basis_tax` | Other schemes. |
| `record_filing_proof`, `upgrade_filing_proof`, `filing_proof` (**anon**) | Hash proofs. |

**Periods**

| RPC | Use |
|---|---|
| `close_fiscal_year`, `close_fiscal_year_finally`, `reopen_fiscal_year` | Year close. |
| `revalue_currency_positions` | Revaluation entries. |
| `fiscal_year_at`, `fiscal_year_bounds` | Year lookups. |
| `import_fiscal_year_for`, `import_books` | Imports. |
| `pack_upgrade(_diff)` ❌ | Pack upgrades. |

**Anonymous** (`anon`, 17 functions): `shared_document`, `filing_proof`, `ekwo_pre_request`
(presents the API key), `present_api_key`, and the policy helpers `is_company_member`,
`company_role`, `has_capability` and similar.

### C2. Helper functions (executable but not an API: rebuild them as private code)

Rounding, amounts and formatting:

- `round_amount`, `rounding_of`, `currency_unit`, `assert_amount_of_currency`;
- `format_number`, `amount_text_format`, `canonical_json`.

Tax lookups:

- `tax_amount_of`, `tax_rate_at`, `tax_point_of`, `tax_payee`;
- `declaration_boxes_of`, `declaration_period_*`, `declared_lines`, `declared_on_of`;
- `deadline_after_period`, `payment_deadline`, `periodic_return_code`.

Territories and VAT schemes (❌ for MY):

- `territory_of`, `territory_within(_for_tax)`, `eu_vat_scope_of`, `is_eu_member`, `vat_prefix_of`;
- `vat_scheme_at`, `vat_scheme_ceilings_crossed`, `vat_scheme_files`.

Numbering:

- `next_entry_number`, `next_matching_number`, `number_counter`;
- `number_shape_of`, `number_shape_refusal`, `numbering_rules`, `catch_up_journal_sequence`.

Matching policy:

- `matching_policy_of`, `matching_search_bounds`, `matching_difference_reasons`, `matching_difference_tolerance`;
- `may_match_on_posting`, `combination_subsets`, `name_agreement`, `name_among_several`;
- `significant_words`, `line_contact_facts`.

Assertions:

- `assert_period_open`, `assert_company_live`, `assert_stated_taxes`, `assert_classifications`;
- `assert_analytic_*`, `assert_document_analytic_axes`, `assert_may_export_company`.

Access checks:

- `is_company_member`, `is_company_owner`, `is_instance_admin`, `is_known_caller`, `is_installer`;
- `can_write_company`, `company_role`, `member_capabilities`, `member_holds`, `has_capability`;
- `key_holds`, `api_key_on_company`, `companies_of_caller`, `caller_companies`, `companies_with_capability`, `may_know_of_company`.

Agent tracking:

- `acting_user`, `agent_call`, `agent_mark`, `agent_posting_mode`.

Derived totals:

- `documents_refresh_totals`, `documents_refresh_amount_paid`, `document_amount_paid`, `documents_allocate_included_tax`;
- `evaluate_totals`, `analytic_refresh_*`.

Account resolution:

- `account_id_by_code`, `account_key`, `resolve_line_account`, `resolve_counterpart_account`;
- `account_rule_catches`, `statement_account_matches`, `statement_rule_catches`, `unmapped_accounts`;
- `accounts_in_use`, `pin_referenced_accounts`, `year_result_account`, `other_comprehensive_income_account`, `opening_journal_id`.

Other:

- `exchange_rate_on`, `label_for`, `legal_mention_treatments`, `party_identifier`;
- `commercial_entity`, `bank_identifier_problem`, `storage_path_company`;
- `document_share_refusal`, `document_territory`, `document_line_split_key`, `document_to_answer`;
- `posted_edit_policy`, `has_opening_entry`, `module_enabled`, `module_entry_id`, `module_is_enabled`;
- `installed_schema_version`, `ekwo_schema_version`, `version_at_least`;
- `tax_filing_values_sha256`, `filing_period`, `filing_rounding`, `filing_tax_movements`;
- `turnover_of`, `turnover_tax_regime_at`, `stated_tax_tolerance`;
- `authenticated_statement_timeout`, `archive_statement_timeout`, `archive_under_current_names`, `attachment_is_filing_deposit_file`, `is_archive_request`, `note_company_export`, `company_scoped_tables`, `default_statement_code`.

### C3. Module RPCs

| Module | Business RPCs |
|---|---|
| `fixed_assets` | `create_fixed_asset`, `generate_schedule`, `run_depreciation`, `dispose_fixed_asset`, `register`, `movements` (helpers: `days360`, `prorata_fraction`, `months_inclusive`, `split_into_months`, `period_end_for`, `period_is_monthly`, `rules`, `can_disable`) |
| `budgets` | `variance` |
| `consolidation` | `create_group`, `add_member`, `end_membership`, `set_rate`, `perimeter`, `translated_balances`, `intragroup_documents`, `intragroup_parties` — **no MCP tool or CLI command; REST only** |
| `contracts` | `upsert_contract`, `upsert_schedule`, `issue_due`, `amend`, `from_template`, `list_contracts`, `list_templates`, `card_of`, `roll_forward`, `render`, `valid_indexation` |
| `crm` | `search_cards`, `card_of`, `upsert_card`, `log_activity`, `log_activity_by_email`, `contact_from_email`, `join_segment`, `leave_segment`, `segment_tree`, `open_deal`, `move_deal`, `place_deal`, `board`, `timeline`, `attach_document`, `detach_document`, `deal_of_document`, `deal_documents_of`, `contact_vcard`, `organisation_of_domain`, `is_generic_email_domain` |
| `einvoicing` | `record_issue`, `record_transmission`, `record_transmission_outcome`, `record_clearance_submission`, `record_clearance_answer`, `clearance_document`, `append_fiscal_record` ❌, `verify_fiscal_chain` ❌, `fiscal_regime`, `log_fiscal_event` |
| `tax` | `estimate`, `record_computation`, `finalise_computation`, `withdraw_computation`, `book_provision`, `plan_instalments`, `prepayment_plan`, `loss_stock` |

### C4. Tables and views (readable or writable over REST, filtered by row level security)

**Core tables (84)**

| Area | Tables |
|---|---|
| Instance and access | `instance`, `instance_admins`, `companies`, `company_members`, `company_invitations`, `api_keys`, `capabilities`, `role_capabilities`, `user_preferences`, `audit_log`, `company_modules`, `modules`, `company_archive_registry` |
| Ledger | `accounts`, `journals`, `journal_sequences`, `fiscal_years`, `entries`, `entry_lines`, `entry_line_analytics`, `reconciliations`, `reconciliation_batches`, `matching_sequences`, `matching_settings`, `lines_left_unnamed` |
| Parties and products | `contacts`, `contact_merges`, `contact_patterns`, `contact_tax_certificates`, `products` |
| Documents | `documents`, `document_lines`, `document_line_analytics`, `document_shares`, `document_unpostings`, `attachments` |
| Payments and bank | `payments`, `bank_accounts`, `bank_statements`, `bank_statement_lines`, `bank_transactions`, `bank_identifier_schemes`, `statement_line_rules` |
| Tax | `taxes`, `tax_postings`, `tax_filings`, `tax_filing_boxes`, `tax_filing_deposits`, `filing_proofs`, `company_filing_periods`, `company_tax_regimes`, `company_vat_schemes`, `declaration_instalments`, `turnover_tax_assessments` |
| Currency | `currencies`, `currency_rates`, `currency_revaluations` |
| Analytics | `analytic_axes`, `analytic_values`, `analysis_aggregates`, `analysis_rules`, `analysis_templates` |
| Imports | `book_imports` |
| Country data (❌ for MY: becomes a code seed) | `country_packs`, `company_packs`, `country_defaults`, `territories`, `chart_templates`, `account_templates`, `journal_templates`, `tax_templates`, `tax_posting_templates`, `tax_report_templates`, `tax_report_box_templates`, `statement_templates`, `statement_line_templates`, `legal_mention_templates`, `classification_schemes`, `vat_schemes`, `vat_scheme_ceilings`, `vat_scheme_forms`, `vat_scheme_instalments`, `turnover_tax_regimes`, `turnover_tax_brackets` |

**Core views (15):**

- `document_header`, `document_line_items`, `document_tax_summary`, `document_legal_mentions`:
  the shape an invoice PDF or e-invoice is written from;
- `api_key_reach`, `bank_statement_continuity`;
- `reporting_accounts`, `reporting_documents`, `reporting_document_lines`,
  `reporting_entry_lines`, `reporting_bank_lines`, `reporting_fiscal_years`,
  `reporting_analytic_axes`, `reporting_analytic_values`, `reporting_analytic_shares`:
  flat views for BI tools.

**Module tables:**

| Module | Tables |
|---|---|
| `fixed_assets` | `fixed_assets`, `depreciation_lines`, `disposals`, `category_templates`, `country_rules` |
| `budgets` | `budgets`, `lines` (view `reporting_lines`) |
| `consolidation` | `groups`, `members`, `rates` |
| `contracts` | `contracts`, `schedules`, `issues`, `amendments`, `templates` (view `deadlines`) |
| `crm` | `cards`, `activities`, `segments`, `segment_members`, `pipelines`, `stages`, `deals`, `deal_documents`, `generic_email_domains` |
| `einvoicing` | `issues`, `transmissions`, `transmission_events`, `clearances`, `fiscal_chain`, `fiscal_events` |
| `tax` | `computations`, `computation_lines`, `company_parameters`, `adjustments`, `losses`, `loss_uses`, `credits`, `prepayments` and 7 `*_templates`/`country_rules` tables |

---

## Part D — other interfaces

| Interface | Where | Use | MY |
|---|---|---|---|
| MCP over HTTP | `packages/mcp/src/http.ts`; hosted at `https://mcp.ekwo.ai/mcp` | Stateless Streamable HTTP: `POST` answers, `GET` returns 405. Authenticated by a user's access token, or by an API key in `X-Ekwo-Api-Key`. **The `service_role` key is refused.** | ✅ the pattern to copy |
| Agent headers | `AGENT_HEADER`, `AGENT_SESSION_HEADER` | Mark a request as coming from an agent, which the audit log and review mode use. | ✅ |
| `@ekwo-ai/core` | `packages/core` | Typed TypeScript client used by the CLI and MCP: bank, CRM, contracts, e-invoicing, identity, registration. | reference |
| `@ekwo-ai/document-reading` | `packages/document-reading` | `readStructured()` (UBL, CII, Factur-X), `readingPrompt()`/`readingSchema()`/`readingOf()` (photo or PDF read by a vision model), `purchaseDraftOf()` (the reading becomes a draft purchase). | ✅ **receipt → draft in chat** |
| Format libraries (MIT) | `packages/formats/*` (24 packages) | Read or write bank, tax and e-invoice files. | Keep: `myinvois`, `csv-statement`, `camt053`, `invoice-pdf`, `trial-balance`, `journal-items`. Drop the EU-only ones: `fec`, `des`, `ecdf`, `vd`, `xaf`, `verifactu`, `fr-ereporting`, `coda`, `cfonb120`, `peppol-ubl`¹, `factur-x`, `intra-consignment`, `vat-consignment`, `xbrl-cbso`, `ponto-`/`qonto-transactions` |

¹ Malaysia also has a Peppol channel (PINT MY), but the pack declares direct
MyInvois submission. Keep `peppol-ubl` only if you add that channel.

---

## Part E — what is missing for an AI-first Malaysia build

Tools Ekwo does not have, which the chat-first product needs:

1. `list_taxes`: taxes are only an MCP resource today, and agents call tools more reliably.
2. `sst02_prepare_filing`, `sst02_settle`, `sst02a_return`: `prepare_filing` and
   `settle_filing` exist as SQL functions but have **no MCP tool**.
3. `approve_document`: the human approval is CLI-only (`ekwo doc approve`).
   In a chat UI it becomes the Confirm button on a proposal card.
4. `post_entry`: there is a SQL function for manual journal entries but **no MCP tool**.
5. `read_receipt`: OCR, then `purchaseDraftOf`, then `create_document`
   (`document-reading` exists but is not wired to a tool).
6. MyInvois:
   - `einvoice_submit` (sign and call LHDN), `einvoice_poll`;
   - `einvoice_consolidated_b2c` (the monthly consolidated invoice for consumer sales);
   - `validate_tin` (LHDN TIN check), `self_billed_invoice`.
7. `sst_threshold_watch`: rolling 12-month taxable turnover against the registration thresholds.
8. Consolidation (groups of companies) has RPCs but **no MCP tool or CLI command**.
9. Payroll (EPF, SOCSO, EIS, PCB) does not exist anywhere in the repository.
