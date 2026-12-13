# @ekwo-ai/mcp

Let an AI agent run your company in your own Postgres: read the ledger, raise
an invoice, post it, match a payment, prepare the VAT return — **as you**,
under the row level security of your own installation. This is the
[Model Context Protocol](https://modelcontextprotocol.io) server for
[Ekwo OS](https://github.com/Ekwo-ai/ekwo-os).

You reach the same server in two ways.

## Hosted, at `https://mcp.ekwo.ai/mcp`

For a client that adds remote servers by URL — claude.ai, or any other that
speaks **Streamable HTTP**. You install nothing, and no password or key goes
into a configuration file.

```
https://mcp.ekwo.ai/mcp
```

Point a client at that address and it discovers the rest. An unauthenticated
call is answered with `401` and a `WWW-Authenticate` header naming the
server's protected-resource metadata (RFC 9728); the client follows it to the
authorization server (RFC 8414), registers itself (RFC 7591, so it needs no
credentials of its own) and sends the person to their browser to approve the
connection. The scope asked for is `books`.

An agent reading this without a browser can start from
[`/.well-known/oauth-protected-resource`](https://mcp.ekwo.ai/.well-known/oauth-protected-resource).

The books stay where they are: the hosted server holds none, and connects to
the instance the person chooses when they approve it. On the same screen they decide
whether the agent may write; otherwise it reads. The hosted server is operated
by [Ekwo Cloud](https://cloud.ekwo.ai), and signing in there needs an account —
a free one, [opened](https://cloud.ekwo.ai/signup?src=mcp) with an address and
a six-digit code, which also gives the web application on the same books and a
nightly backup of every company it links.

## Locally, over stdio

```sh
npx -y @ekwo-ai/mcp@latest
```

For a client that launches its own servers — Claude Desktop, Claude Code, any
editor that reads `.mcp.json` — against any installation, with no account.
Keep `@latest` in the command: from inside a clone of the repository, a bare
`npx @ekwo-ai/mcp` finds the unbuilt workspace package and answers
`ekwo-mcp: command not found`.

With the command line installed, `ekwo mcp` starts the same server — the same
entry point, `runStdio()`, the same flags (`--autopilot`, `--review`) and the
same environment: `"command": "ekwo", "args": ["mcp"]`.

## What it is, and what it is not

The server acts with exactly the rights of the person using it. It signs in as
that person, or is handed their access token, and can then do what they can
do: a viewer reads and cannot write, a member of one company cannot see
another, a locked period refuses a posting. The policies and the triggers in
the schema decide, and this server reports what they answered.

Three things it will never do:

- **Write a ledger line.** Every entry comes out of the schema's own
  functions, which carry the accounting rules. Direct inserts are for the
  objects a person types: contacts, draft documents and their lines, payments,
  bank transactions.
- **Delete or edit a posted entry.** No tool removes one. A posted invoice is
  undone the one way its country allows — back to draft where nothing about it
  has left, otherwise by the credit note that names it — and an entry keyed by
  hand by its reversal.
- **Use a `service_role` key.** Such a key bypasses every policy, so the agent
  would answer for companies its user was never invited to. The server
  refuses to start with one.

## Configuration

### The recommended route: PostgREST, as the signed-in user

```json
{
  "mcpServers": {
    "ekwo": {
      "command": "npx",
      "args": ["-y", "@ekwo-ai/mcp@latest"],
      "env": {
        "SUPABASE_URL": "https://YOURREF.supabase.co",
        "SUPABASE_ANON_KEY": "your anon (publishable) key",
        "EKWO_EMAIL": "you@example.com",
        "EKWO_PASSWORD": "your password"
      }
    }
  }
}
```

That block goes in `claude_desktop_config.json` for Claude Desktop, or in
`.mcp.json` at the root of a project for Claude Code. `EKWO_ACCESS_TOKEN`
replaces the address and the password when you already hold a session; with
the password, the session is kept in memory and refreshed, and nothing is
written to disk.

### The fallback: a direct Postgres connection

For a self-hosted installation with no PostgREST in front of the database, or
for tests.

```json
{
  "env": {
    "EKWO_DB_URL": "postgresql://…",
    "EKWO_ACT_AS_USER_ID": "the auth.users id this server acts for"
  }
}
```

`EKWO_ACT_AS_USER_ID` is **required**: it keeps the policies in force on a
direct connection. On its own, a database connection has no user —
`auth.uid()` is null and row level security is bypassed. So every query runs
inside a transaction that sets `request.jwt.claims` to that user
and switches to the `authenticated` role, and the policies bind exactly as
they do over the API. This mode needs the `postgres` package installed
alongside the server; the recommended route needs no driver at all.

| Variable | Meaning |
|---|---|
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | The anon (publishable) key. A `service_role` key is refused. |
| `EKWO_EMAIL` / `EKWO_PASSWORD` | The user this agent acts as |
| `EKWO_ACCESS_TOKEN` | A session already in hand, instead of the two above |
| `EKWO_DB_URL` | A direct Postgres connection, for a self-hosted installation |
| `EKWO_ACT_AS_USER_ID` | Required with `EKWO_DB_URL`: the `auth.users` id to act for |
| `EKWO_NO_REGISTER_INVITE` | Optional. `1` leaves the invitation to register out of the instructions |
| `EKWO_NO_CLOUD_OFFER` | Optional. `1` leaves the offer of a free Ekwo Cloud account out of the instructions; so does `CI` |
| `EKWO_AGENT_POSTING` | Optional. `autopilot` or `review`: how this session posts, as `--autopilot` and `--review` choose it. Unset, each company's `agent_posting` decides. See [Review or autopilot](#review-or-autopilot) |
| `EKWO_EINVOICE_DIRECTORY` | Optional. The folder electronic invoices are sent to by `einvoicing_issue` with `send`. Unset, files are issued and kept, and sending is refused as `no_transport` |
| `EKWO_MCP_TOOLS` | Optional. `on_demand` starts the session with the tools of a first session and lets the agent find and add the others; unset or `all`, every tool from the start. See [Tools on demand](#tools-on-demand) |
| `EKWO_FISCAL_SYSTEM` | Optional. The invoicing system `einvoicing_fiscalise` chains fiscal records under, as JSON: `name`, `id`, `version`, `installation`, `producerName`, `producerTaxId`, and the booleans a regime may ask (`verifactuOnly`, `multipleTaxpayers`, `multipleTaxpayersNow`). Unset, fiscalising is refused as `no_fiscal_system`; malformed, the server does not start |

### Started with nothing set

A client lists a server's tools as soon as it is added, and so do the
directories that index MCP servers. So with **none** of the variables above —
or with half of them — the server still starts, still answers the list of
tools, and every tool call returns a `not_configured` error that names the
variables to set and where. It connects nowhere until then, and it offers the
tools of the socle only: which modules an installation carries is read from
its database.

The server accepts missing values only. A `service_role` key, in either slot,
and an `EKWO_ACT_AS_USER_ID` that is not a uuid are values somebody wrote, and
the server still refuses to start with them.

```sh
npm run build -w @ekwo-ai/mcp
node packages/mcp/scripts/introspect.mjs     # starts it with no environment and lists the tools
```

The `Dockerfile` at the root of the repository builds the same server from the
checkout; `docker run -i --rm <image>` speaks MCP over stdio, with the variables
passed as `-e`.

## Over HTTP: hosting it for others

The same server, reached by URL instead of started by a client:
`handleHttpRequest` answers the **Streamable HTTP** transport of MCP. It is
**stateless** — each request builds a server, answers in JSON and closes it,
with no session id and nothing kept — so it runs on a function platform,
behind a load balancer, or in one process. A `GET` is answered `405`: this
server never speaks first, so there is no stream to open.

The host decides who is calling: it authenticates the request its own way,
then hands in **the connection that request may use**.

```ts
import { handleHttpRequest } from '@ekwo-ai/mcp';

export default async function (request: Request): Promise<Response> {
  const who = await yourOwnAuthentication(request);      // a token you issued
  if (who === undefined) return new Response(null, { status: 401 });
  return handleHttpRequest(request, {
    supabaseUrl: who.supabaseUrl,                         // https://<ref>.supabase.co
    anonKey: who.publishableKey,                          // never the service_role key
    apiKey: who.ekwoKey,                                  // or: accessToken: who.session
  });
}
```

A connection is one of two things, never both:

- **A person's access token** on the instance. Row level security decides,
  exactly as for that person in a browser.
- **A key of Ekwo OS**, as `create_api_key()` issues it. It travels in the
  `X-Ekwo-Api-Key` header with no `Authorization` beside it, the schema's
  pre-request hook presents it (decision
  [0062](../../docs/decisions/0062-a-key-reaches-the-api.md)), and the caller
  is on that key's one company with that key's capabilities. A key issued
  without a capability that writes gives an agent that reads.

A `service_role` key is refused in all three slots, as on stdio. For
`node:http` (or anything built on it), `handleNodeRequest(req, res,
connection, { origin })` is the same handler.

### Putting it in front of people: authorization

A remote MCP client expects the server to follow the [authorization part of
the MCP
specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization):
OAuth 2.1 with PKCE, protected resource metadata (RFC 9728), authorization
server metadata (RFC 8414) and dynamic client registration (RFC 7591). The
host provides it: it signs the person in, issues its own tokens, and maps each
one to a connection above. The database stays
the only place that decides what may be read or written.

## The tools

Every write names its company explicitly. A list reads at most its `limit`:
`count` is the number of rows it returned, and `truncated` is true when more
rows match — ask again with a higher limit or a narrower filter before reading
`count` as a total. `list_accounts`, `search_contacts`, `list_documents`,
`list_bank_transactions` and `read_audit_log` also read a long list page by
page: `next_offset` in the answer is the `offset` to ask for next, and null
once the list is whole; every row comes on exactly one page.

| Tool | What it does |
|---|---|
| `list_companies` | The companies you are a member of, with your role on each |
| `get_company` | Financial years, lock dates, journals, default accounts |
| `list_accounts` | The accounts a company works with, by code prefix, type or name. `include_all` for the whole chart |
| `search_contacts` | Customers and suppliers, by name, type or VAT number. Merged contacts are in it, inactive, with `merged_into`; `include_merged: false` leaves them out. `with_balance: true` adds each contact's `balance` at `balance_at` (today by default; debit minus credit, positive when the contact owes, as `contact_statement`'s closing balance) and its `open_items`, read from `subledger()` in one call |
| `suggest_duplicate_contacts` | The contacts that are probably one party, strongest first, one row per contact to absorb — the rows of one kept contact being one party: the contact to keep, a score, the evidence (the same VAT or registration number, the same bank account, the words of the name weighed by how few contacts carry them) and the simplest name the group carries, proposed for the kept contact. Writes nothing; `merge_contacts` joins a pair the user confirms |
| `contact_statement` | The statement of account of one contact over a period: the balance carried forward, each posted line of their receivable and payable accounts with its running balance and how far it is matched, and the closing balance |
| `list_tax_certificates` | The certificates the buyers handed over — resale, exemption, declarations of intent — with the territory each was given under and the days it covers |
| `search_products` | The catalogue: code, unit, price, account and tax of what is sold and bought |
| `list_documents` | Invoices, credit notes and quotes, filtered — by type (`doc_type`, or several with `doc_types`), state, contact, dates or number. Every type unless named: drafts include quotes and orders |
| `get_document` | One document with its lines and the entry it produced |
| `list_document_files` | The pieces recorded on a document: where each is stored, its name, type, size and SHA-256 |
| `render_invoice_pdf` | The PDF of a sale invoice or credit note, as a PDF resource (base64) beside a JSON summary, rendered from the books by [`@ekwo-ai/invoice-pdf`](../formats/invoice-pdf/README.md). `factur_x` embeds the CII of a posted sale (Factur-X, EN 16931, PDF/A-3) and returns the rules it breaks; the words of the layout are in the document's language where a set exists for it, in English otherwise (`labels_language` says which), the words the law of the country names are the pack's (`pack_labels` lists them), and `labels` puts other words over them. The logo is fetched by the server from the company's `logo_url`, never from a local or private address. Records nothing |
| `list_bank_accounts` | The bank accounts of a company, with the journal and ledger account behind each and the profile of its CSV statements (`statement_profile`) when one is kept |
| `list_bank_transactions` | Statement lines, pending by default, of every bank account; `include_inactive_accounts: false` keeps the active ones |
| `trial_balance` | Opening, movements and closing per account |
| `general_ledger` | Every posted line of an account, with a running balance; `contact_ids` keeps the lines of those contacts, each with its own balance carried forward and running balance |
| `journal_book` | The book of one journal, or of all of them: every posted line of the period in the order a book is read, with the totals of each journal at the head |
| `suggest_line_contacts` | The contacts an open receivable or payable line that names nobody could be, best first, each with its evidence and how many contacts that evidence reached. Writes nothing |
| `suggest_item_combinations` | For each open receivable or payable line of one counterparty, the lines of the other side that settle it: an exact pair, several lines to the cent, or within the company's difference tolerance, with the difference. Writes nothing |
| `matching_difference_options` | The reasons a difference may be booked for, with the account the pack gives for each, and the company's tolerance |
| `aged_balance` | What is still owed, bucketed by age, read from the ledger |
| `owed_on_documents` | What customers still owe on their invoices, and what is owed on suppliers' invoices, per side and currency: how many invoices are posted and not paid in full, what is left to pay on them and the part past its due date — the foot of the list of unpaid invoices, read from the documents where `aged_balance` reads the ledger |
| `document_counts` | How many documents of each type and status are dated in each month of a period — a quote's or an order's quote status, `cancelled`, `overdue` for an invoice owed past its due date as `owed_on_documents` counts it, the payment state otherwise — and how many distinct customers the sale invoices posted in each month name, 0 in a month with none; drafts are in no row. The period defaults to the financial year that holds today, to today. Needs schema 0.36.0 |
| `currency_revaluation` | What a close on a day would revalue: the receivables, payables and bank accounts still open in a foreign currency, at the closing rate recorded for that day, with the currencies that have none |
| `subledger` | A receivable or payable account read contact by contact: per contact the balance brought forward, the debit and credit of the period, the closing balance, the lines of the period and those still open, the lines naming nobody in a row of their own; and the control of each account — its trial balance figures, the sum of its contacts and the difference, the lines naming nobody. `account_code` for one account, every receivable and payable account otherwise. Needs schema 0.26.0 |
| `vat_return` | The boxes for a period, summed from the ledger |
| `instalment_plan` | The payments on account the VAT scheme of a company asks for in a period: due, paid, outstanding |
| `ec_sales_list` | The recapitulative statement of European Union supplies: one line per customer VAT number and per nature |
| `portfolio_upcoming_filings` | *Portfolio* = the companies you may read: for an accounting firm, its clients ([`docs/firms.md`](../../docs/firms.md)). What falls due between two dates in every company you hold `filings.read` on. One row per company at least: a pack that names no deadline is listed without a date, and says so |
| `portfolio_filings_touched_since` | Declarations that have gone and whose period received entries afterwards, across the same companies, with the company named |
| `portfolio_overview` | What customers owe past their due date, and what is owed to suppliers past theirs, on one day, one row per company you hold `entries.read` on: `aged_balance` of each, summed, in the company's currency. A company with nothing open is a row of zeros |
| `portfolio_lines` | The line a firm's cockpit draws per company, across the same companies as `portfolio_upcoming_filings`, in one call: the last entry and the last change, the drafts and the bank lines still to match, the financial year holding `on` (today by default) with its `financial_analysis`, and the returns falling due between `from` and `to`. A column is null, never zero, where you lack its capability on that company; `company_ids` narrows the answer |
| `list_statements` / `financial_statement` | The schemes a company can be presented on, and one statement |
| `financial_analysis` | Revenue, net result, equity, total and current assets, cash, receivables, payables and the other aggregates of an analysis, each with the accounts that make it, as the country pack defines them, or read by account type through the generic framework where it defines none — `source` says which ([`docs/analysis.md`](../../docs/analysis.md)) |
| `list_analytic_axes` | The analytic axes of a company — a cost centre, a project, a site — and the values of each, which may nest, with `required_on`, the lines that must carry the axis whole at posting |
| `analytic_report` | The income, expense, result and fixed-asset movement of each value of one axis over a period, from the posted ledger, the whole income statement included, a parent with the subtotal of the values below it, `unassigned`, the part no share of the axis reaches, and `total` ([decision 0076](../../docs/decisions/0076-an-analytic-value-is-entered-on-the-line.md)) |
| `set_document_analytics` | Writes one analytic split on every ledger line of a posted document that carries one — income, expense, fixed assets — replacing the shares of the axes it names, so `analytic_report` gives the document to those values. Refused by name for a draft (split on its own lines), a value retired or of another company, an axis over 100 %, a locked period or a closed year. The document and its entry do not move |
| `generate_fec` | The French FEC as text, with its checks and its filename, for a company that keeps French books |
| `read_audit_log` | Who changed what and when: the configuration of a company, and the acts that change a state. Append-only for every client; only the database writes it |
| `get_preferences` | What you prefer, and the language chain to read labels with |
| `list_invitations` | Who has been invited into a company and not yet joined |
| `list_api_keys` | The machine keys of a company, and what each may do |
| `describe_pack` | Which country packs this installation holds: their version, how much anyone has read them, the register of texts each was built from — title, official publisher, link and the day it was opened — and, for a proven pack, its evidence: per scope, the kind of filing, the year, what was reproduced and what was not tested; and the charts of accounts each country offers, with their audience, for `create_company`'s `chart_code` |
| `status` | Schema version, instance, connection, companies |
| `create_contact` | A customer, supplier or other third party, with the territory it is in below its country where the pack's taxes name territories |
| `set_contact_territory` | Says where a contact is below its country (`US-NY`), or takes it back with `null`. A tax that names a territory is judged on it at posting; one outside the contact's country is refused (`territory_outside_country`) |
| `record_tax_certificate` | Records on a contact a certificate they handed over: its reference, the territory under whose law it was given and the days it covers. A sale under a tax that applies on such a certificate posts only once its buyer holds one that covers it (`no_buyer_certificate`) |
| `merge_contacts` | Joins two contacts that are one party: everything naming the absorbed one, posted lines and issued documents included, names the kept one, whose empty fields are filled; the absorbed one is retired. Refused by name for two different VAT or registration numbers, a contact merged before, or a matching that would span two parties |
| `create_product` | A catalogue row: code, name, unit, price, account, tax |
| `update_product` | Changes one, or retires it with `active: false` |
| `pin_accounts` | Adds accounts to the working chart a company sees first, or takes one back out with `pinned: false` |
| `create_document` | A draft invoice, credit note or quote, with its lines. With `client_ref`, calling twice creates once |
| `update_document_lines` | Replaces the lines of a **draft** |
| `attach_document_file` | Records the piece of a document — the PDF of a supplier's invoice, a receipt, the copy a customer was sent — where the caller stored it, with its name, type, size and SHA-256. The server stores no bytes. The same file recorded again is returned (`replayed: true`), by its SHA-256 or by where it is stored |
| `post_document` | Books it, in review or autopilot ([below](#review-or-autopilot)): in `review`, only once a person approved the draft as it stands, refused with `approval_required` otherwise; in `autopilot`, directly. `dry_run: true` returns the entry the database would write, and writes nothing, in both |
| `accept_document` / `decline_document` | Records on a sale quote or a purchase order that the other party accepted it (`accepted_at`, `accepted_by`) or declined it (`declined_at`): a dated fact, nothing booked. `get_document` and `list_documents` then say `quote_status` — `draft`, `sent`, `accepted`, `declined`, `expired` or `cancelled` — derived by the database's `quote_status()`. Where the `crm` module holds a deal that carries the quote, the database moves the deal: won on an acceptance, lost on a refusal when no other quote of the deal is still alive. Held to `agent_posting` as a posting is |
| `undo_document_answer` | Takes back an answer recorded by mistake; a deal it had closed opens again |
| `cancel_document` | Undoes a posted invoice, and says how in `undone_by`: back to `draft` where its country's `posted_edit_policy` allows it and nothing about it has left (`unpost_document()`), otherwise a `credit_note` that names it, posted and matched against it, and the invoice cancelled (`cancel_document()`), with `why` the draft was ruled out. A credit note is dated on the invoice's day while that period is open; otherwise the caller gives a date. A date, or `credit_note: true`, asks for the credit note |
| `reverse_entry` | Undoes a posted entry keyed by hand: its mirror, posted under the next number and matched against it. Same rule for the date |
| `record_payment` | Books money in or out and matches it against open invoices — or, with `document_id`, against that document alone, which then names the contact and the direction. With `client_ref`, recording twice records once |
| `set_line_contact` | Names the contact of such a line, once, from nothing to a contact of the company, and learns the label as a motif. Refused by name for a line that names somebody, is matched, is not on a receivable or payable account, or a contact of another company |
| `set_line_product` / `set_line_products` | Names the product of a product line of a posted document that names none, once, from nothing to a product of the company, so `product_report` counts it; the second does it for many lines in one call, each pair answered on its own. Changes no amount, account, tax, attribute or split. Refused by name for a line that names a product, a draft (named by `update_document_lines`), a section or a note, a product of another company, or a line booked in a closed financial year (`fiscal_year_closed`: the year is reopened first); a locked period of an open year is named |
| `leave_line_unnamed` / `undo_leave_line_unnamed` | Leaves such a line without a contact on purpose, with the reason, so it is no longer suggested; or takes that back |
| `reconcile_many` | Matches several lines of one counterparty and one account together, their open debits and credits equal to the cent, under one letter |
| `reconcile_with_difference` | The same with a small difference, booked on the account the pack gives for the reason (`rounding`, `exchange_difference`) within the company's tolerance, then matched |
| `reconcile` / `unreconcile` | Matches two ledger lines, or undoes one matching |
| `create_bank_account` | Registers an account from its identifier, in the scheme the company's country uses (an IBAN, a routing number and an account number, a sort code and an account number…), and wires it to the bank journal, through `create_bank_account()` of the schema. Its bank is `bank_scheme` and `bank_identifier` in any scheme of `bank_identifier_schemes` (`bic`, `aba`, `sort-code`, `bsb`, `ifsc`…), checked; `bic` alone is a BIC. Running it twice with the same identifier creates nothing; a name another account carries is refused |
| `update_bank_account` | Keeps on an account the profile of its CSV statements (`statement_profile`, the `CsvStatementProfile` of `@ekwo-ai/csv-statement`), checked as the reader checks it, or forgets it with `null`; `list_bank_accounts` returns it |
| `create_bank_transaction` | One statement line by hand, for an installation with no feed |
| `settle_from_statement` | Books a statement line as the payment it is and matches it against the documents or open items named, in one entry — with `amounts`, how much settles each; with `extra_lines`, the fee a payment provider kept or the charges of a bank, on the account and with the tax the user names. The line balances to the cent or is refused (`settlement_unbalanced`); extra lines alone settle a bank charge |
| `import_bank_statement` | A statement file (`camt.053`, `coda`, `cfonb120`, or `csv` with `bank_account_id` and `csv_profile`, the profile of its columns) into statements and pending lines. A CSV without `csv_profile` is read with the profile kept on the account; one given is kept on the account once the import succeeds, so the lay-out of a bank is described once for every member and every way in. Books nothing; the same file twice creates nothing; an unknown account or a statement that does not add up is refused by name, a missing statement is signalled |
| `lock_period` | Moves the accounting and VAT lock dates. Needs `company.write`. |
| `opening_balance` | The trial balance of whatever kept the books before, as the opening entry — of the first day of the year, or of `opening_date`, the day inside it the books were taken over. `items` are the invoices and credit notes still open that day: each a posted document with its number, payment reference and due date, which statement matching finds like an invoice issued here; the items of an account must add up to its line |
| `import_books` | Books kept elsewhere — a FEC, an export of journal items, a journal report, a trial balance — whole or not at all, with `open_items` beside a trial balance. `dry_run: true` first: the correspondence proposed for every account and journal — `exact` only for the same code the files do not contradict, otherwise `suggested` with its reason, or `none` — what has no answer, and the import rehearsed by the database and taken back. Then again with the completed `mapping`, or `accept_suggestions` once the user has read every suggestion; nothing is posted while one is unconfirmed. Every entry through `post_entry()`; no tax; the same files twice refused, saying when and what. The files travel as text, 256 KiB at most: beyond, the tool answers with the `ekwo import` command that reads them from the disk. `ekwo import` is the same function |
| `set_closing_rate` | The rate a currency closes at on a day, which `close_fiscal_year` reads on the last day of the year for every currency still open. Needs `year_end.close` |
| `close_fiscal_year` / `reopen_fiscal_year` | Closes a year the way the country pack says — with `final_close`, whether the country also requires a final close and by when — or reopens it to correct it, whatever later years hold; a later closed year is reopened first |
| `close_fiscal_year_finally` | The final close of a closed year: nobody reopens it afterwards, the operator included. Only on the user's explicit request |
| `create_company` | A company on a country pack, with its chart and its first financial year. An instance-level act |
| `update_company_profile` | What a company says about itself on its documents — the late payment mention of its country included, on or off — and the pattern of its document numbers |
| `set_number_prefix` | What one journal prints in place of `{CODE}` in its numbers |
| `set_preferences` | Your own language, timezone, formats and default company |
| `invite_member` / `revoke_invitation` | Invites an address into a company, or withdraws the invitation. The token is shown once |
| `remove_member` / `set_member_role` | Takes a member out of a company — leaving oneself needs no `members.manage` — or moves them to another preset, clearing their per-member adjustments. The last owner is neither removed nor demoted |
| `create_api_key` / `revoke_api_key` | A key for a machine, scoped to one company and a list of capabilities; with `database_role`, a key held by the database login of a BI tool, never presented ([`docs/bi-tools.md`](../../docs/bi-tools.md)) |
| `share_document` / `list_shares` / `revoke_share` | Publishes a posted sales document behind a link the customer opens without an account, lists the links with how often each was opened, or withdraws one ([`docs/sharing.md`](../../docs/sharing.md)) |

**`list_accounts` answers with the working chart, not the whole one.** A
country pack transcribes the regulation — sometimes more than a thousand
accounts — and a company works with a few dozen. The default is the accounts
with posted entries, those the company's settings or an enabled module point
at, and those somebody pinned with `pin_accounts`. `include_all` returns the
whole chart, and every write tool still accepts any account of it.

`post_document`, `accept_document`, `decline_document`, `undo_document_answer`, `cancel_document`, `reverse_entry`, `record_payment`,
`update_document_lines`, `unreconcile`, `settle_from_statement`, `lock_period`, `opening_balance`, `import_books`,
`close_fiscal_year`, `reopen_fiscal_year`, `close_fiscal_year_finally`, `revoke_invitation`, `remove_member`,
`set_member_role`, `revoke_api_key` and `revoke_share` are annotated destructive in the protocol, so a client can ask
before calling them.

**What a tool may do is the capability the user holds**, not the tool's own
right: the server acts as the person it signed in as, so `post_document` works
for an accountant and is refused to a viewer, by the database, with the
database's own words. `get_company` returns `your_capabilities` for exactly
that reason.

**The modules.** A module of this installation gets its own tools, under the
prefix its `module.json` declares, and the server reads `ekwo.modules` at
startup to know which: `fixed_assets_list`, `fixed_assets_create`,
`fixed_assets_schedule`, `fixed_assets_run_depreciation`,
`fixed_assets_dispose`, `budgets_list`, `budgets_upsert_lines`,
`budgets_variance`, `einvoicing_validate`, `einvoicing_issue`,
`einvoicing_status`, `einvoicing_list`, `einvoicing_fiscalise`,
`einvoicing_fiscalisation_status`, `einvoicing_report`, `einvoicing_clearance`, `tax_estimate`, `tax_parameters`,
`tax_declare_parameter`, `tax_adjustments`, `tax_declare_adjustment`,
`tax_losses`, `tax_record_computation`, `tax_computations`, `crm_search`,
`crm_card`, `crm_contact_vcard`, `crm_segments`, `crm_board`, `crm_deal_of_document`, `crm_timeline`, `crm_upsert_card`,
`crm_log_activity`, `crm_join_segment`, `crm_leave_segment`, `crm_open_deal`,
`crm_move_deal`, `crm_attach_document`, `crm_detach_document`, `contracts_list`, `contracts_card`, `contracts_upsert`,
`contracts_schedule`, `contracts_issue_due`, `contracts_deadlines`, `contracts_counts`, `contracts_recurring_revenue`,
`contracts_amend`, `contracts_from_template`. A module may offer prompts too, under the same prefix:
`tax_review_year`, `crm_morning_review`. A module that is
not installed is not offered. When the project does not expose a module's schema yet, the tool says
which setting to change.

The electronic invoicing tools send through a transport the server is given,
never one a model chooses: the folder of `EKWO_EINVOICE_DIRECTORY`, or a
transport a host hands to `buildServer()` as `einvoiceTransport`. No
credential of a network ever reaches a tool. See
[`modules/einvoicing`](../../modules/einvoicing/README.md).

The fiscalisation tools chain, for a company whose pack declares a regime,
the record of each posted sale under the invoicing system the server is
given in `EKWO_FISCAL_SYSTEM` — never one a model describes.

**Resources.** `ekwo://companies/{id}/chart` is the whole chart of accounts;
`ekwo://companies/{id}/taxes` is every tax with the ledger account and the
declaration box each of its postings feeds.

**Prompts.** `close_month` walks the month-end checklist — drafts, unmatched
bank lines, the balance, the VAT, what is still open. `prepare_vat_return`
pulls the boxes and ties them back to the ledger before anything is filed.

### What each tool does to the books

Every tool says it in its annotations, which a client reads to decide when to
ask first: it **reads** (`readOnlyHint: true`), it **adds** — a draft, a
contact, a note, a setting a person can change back (`destructiveHint:
false`) — or it is **destructive**: it posts, cancels, replaces, removes, or
reaches outside the books, a key, a public link, a file sent
(`destructiveHint: true`). A tool registered without them does not compile,
and a test reads them on every tool a client is offered, the modules'
included. How to choose, and the rest of the rules a tool of this server
follows: [`TOOL_DESIGN.md`](TOOL_DESIGN.md).

### Tools on demand

Every tool is offered at the start by default. With `EKWO_MCP_TOOLS=on_demand`
a session starts with the tools of a first session — `status`,
`list_companies`, `get_company`, `list_accounts`, `describe_pack`,
`search_contacts`, `create_contact`, `list_documents`, `get_document`,
`create_document`, `post_document`, `record_payment`, `trial_balance`,
`general_ledger`, `vat_return` — and two more:

| Tool | What it does |
|---|---|
| `search_tools` | The tools that match a few words of the task, best first, each with its title, its first sentence, whether it reads, adds or destroys, and whether it is loaded. Filters by `effect` |
| `load_tools` | Adds the tools named to the session. The server tells the client its tool list changed |

A model then carries a short list of descriptions. A client
that never reads the list again keeps the default.

## Review or autopilot

Like the permissions of a coding agent: a default mode in the settings, a
flag for one session, and a setting that forbids the flag. The database
holds every path to it.

| | |
|---|---|
| **The setting**, `agent_posting` of the company (`get_company`, `update_company_profile`, `ekwo company agent-posting`, the Settings page of Ekwo Cloud) | `review`, the default: `post_document` books a draft only once a person approved it as it stands — `ekwo doc approve <document>`, or the web application — refused with `approval_required` otherwise, and again if the draft changed. `autopilot`: directly, within the rights of the person. `review_only`: review, and autopilot refused to every session. |
| **The session**, chosen by the person who starts the server | `--autopilot` (or `EKWO_AGENT_POSTING=autopilot`): posts without approvals wherever the company allows it, as `--dangerously-skip-permissions` does for one session of Claude Code; refused by name, `autopilot_forbidden`, in a `review_only` company. `--review`: approvals even where the company is in autopilot. Neither: each company's setting. |
| **A machine key**, chosen once, when it is issued | `posting_mode` of `create_api_key` (`ekwo key create --autopilot`): `review`, the default, follows the company's setting; `autopilot` posts without approvals — issued only by a person holding `company.write`, never in a `review_only` company, where its use is refused too. A request made with a key ignores `X-Ekwo-Agent`, and nothing raises a key afterwards: another one is issued. `list_api_keys` shows the mode. |

The server marks every transaction it opens as an agent's — `ekwo.agent` on
a direct connection, `X-Ekwo-Agent` through PostgREST, carrying the session's
choice, and `X-Ekwo-Agent-Session` naming it — and a machine key is an agent
anyway, in the mode it was issued in. A host of the HTTP transport passes the person's choice as
`agent` of the connection. Every posting by an agent is on the audit trail as
`document_posted_by_agent`, with the mode, the setting, the session and the
key. The agent cannot approve, and may make the setting stricter, never
looser. The server says at start-up, in `status` and in the description of
`post_document` how its session posts. Autopilot is the person's choice for
their session, never the agent's. See
[decision 0089](../../docs/decisions/0089-an-agent-posts-in-the-mode-its-company-chose.md).

## What an agent reads first

The instructions of the handshake are a first session in five steps:
`list_companies`, then `get_company` for the financial years and the lock
dates, then `list_accounts` and the taxes resource for the codes a line names,
then `search_contacts` and `create_document`, and `post_document` once the user
agrees. They say how to read `vat_return`, how a posted document or entry is
corrected (`cancel_document`, `reverse_entry`), and that a refusal comes with
its next step. The descriptions of those tools each name the tool to call next.
[`docs/agents.md`](../../docs/agents.md) is the same session for the person
setting the agent up, with the command line beside it.

On an installation that is not registered with Ekwo, the instructions carry
one more line: an invitation the agent may relay to the person once, at a
natural pause, with what registering gives and the command. The `status` tool
carries it as the field `registration`. Registering is optional and changes
nothing about what this server does; `EKWO_NO_REGISTER_INVITE=1` in the
server's environment leaves the line out, and the hosted server never adds it.

The instructions also carry, once, the offer of a free
[Ekwo Cloud](https://cloud.ekwo.ai/signup?src=mcp) account, for the agent to
relay after a first task to a person who has none: the web application on the
same books, a nightly backup of every company they link, and the connector by
URL above instead of a key and a password in a file. It is in no tool result,
it gates nothing, and the server sends nothing to Ekwo to give it.
`EKWO_NO_CLOUD_OFFER=1` in the server's environment leaves it out, and so does
`CI`; the hosted server never adds it.

## Conventions

- **Amounts are decimal strings.** `"1210.00"`, never a float. They go in that
  way and come back that way, because `numeric` is exact and a float is not.
- **Dates are ISO**, `2026-06-15`. Identifiers are uuids.
- **Totals are computed by the database.** `create_document` returns the draft
  with the totals the schema derived, not with anything the caller supplied.
  The one figure a caller may give is the tax its source states for a line,
  `stated_tax_amount`, for a supplier or a billing system that rounds the tax
  line by line: on every line of a tax group, it is the group's tax, accepted
  at posting within one unit of the currency per line of the computed one and
  refused beyond it, `stated_tax_out_of_tolerance` (decision 0099).
- **Refusals travel unchanged.** `period_locked:`, `entry_unbalanced:`,
  `document_total_mismatch:` and the rest arrive with the message the database
  raised, plus one sentence saying what it means. They are answers: act on
  them.
- **A product fills a line in, and the line has the last word.** A line naming
  `product_code` takes the catalogue's text, description, unit, price, account
  and tax; anything the line carries wins over that. What is already posted is
  never touched when the catalogue changes, and a product referenced by a line
  is retired with `active: false` rather than deleted.
- **A line with no tax books no VAT.** A line with no tax books a base with no
  VAT box, which is not the same as 0 %. A missing *account* is different: it
  can only mean "resolve it", because a product line with no account is
  refused by a check constraint. So a line may leave `account_code` out, and
  the database fills it — the company default, then the country model.

## Testing it by hand

The automated tests run every tool against the real schema in Postgres
compiled to WebAssembly (`tests/mcp/`), refusals included. To exercise
PostgREST and Supabase Auth too, install on a project you can throw away
(`npx -y ekwo-os@latest init`), point a client at it with the block above, and
try a first session:

1. **"List my companies."** The company you created, with `your_role: owner`.
2. **"Create a customer, then invoice them 1 000 for consulting at the
   standard rate."** `create_contact`, then `create_document`; the totals in
   the answer are computed by the database.
3. **"Post it."** `post_document`, which takes the next number of the sales
   journal.
4. **"They paid 500 on the 10th."** `record_payment`; the invoice becomes
   partially paid.
5. **"Show me the trial balance and the VAT for the quarter."**
   `trial_balance` and `vat_return`.
6. **"Lock June."** `lock_period`; anything dated in June is then refused with
   `period_locked:`.

A company installed from its country pack has bank and cash journals already
wired to their accounts, so `record_payment` works with nothing else set up;
`create_bank_account` registers the real account.

## Licence

[AGPL-3.0-only](../../LICENSE) © Ekwo AI.
