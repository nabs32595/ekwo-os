# Malaysia AI-first ledger — architecture spec

A Malaysia-only, API-first and agent-first accounting SaaS. Built with
**Nest.js + MongoDB + Firebase Auth**, with a **Vue.js chat-first client**.
Ekwo OS is the functional reference: this spec maps every Ekwo capability onto
the new stack. Nothing is copied: the code and data are written fresh.

---

## 0. Ground rules decided up front

| Topic | Decision | Why |
|---|---|---|
| Licence | **Use Ekwo OS as a reference only.** Do not copy its SQL, TypeScript or pack files. Re-derive Malaysian tax facts from the primary sources (Acts, RMCD guides, the LHDN SDK). `@ekwo-ai/myinvois` is MIT and may be used as a dependency. | The Ekwo core is AGPL-3.0. Copying it into a closed SaaS would oblige you to publish your source. |
| Country | Malaysia only: MYR as the base currency; SST codes and SST-02 are built in, not loaded from a pack. | Removes the whole pack/template/i18n layer: about 30 % of Ekwo's tables. |
| Database | MongoDB **replica set** (transactions need one, even with a single node). | Multi-document transactions are needed for every posting. |
| Money | Stored as `Decimal128`; computed with `decimal.js`; sent over the API as strings, `"1500.00"`. Exchange rates use 6 decimals. | Never use JS `number` for money. |
| Auth | Firebase Auth on the client; Nest verifies the ID token with `firebase-admin`. Roles live in MongoDB, not in custom claims. | Membership changes take effect without forcing a token refresh. |
| Integrity | The database no longer enforces the accounting rules; **one write path** does (`LedgerService`). No controller, agent tool or job writes `entries` directly. | This is the price of MongoDB: Ekwo's ~180 triggers and check constraints become domain code plus tests. |
| AI | Every capability is a **command** with a JSON schema. The same command backs a REST endpoint, an MCP tool and an in-app agent tool. | "API and agent first" means one surface, three transports. |

### Scale of the work

Ekwo's core is about 86k lines of SQL, ~130 tables, ~765 functions and ~180
triggers. "Scaled down, no functionality removed" here means:

- remove the multi-country machinery (packs, templates, translations, 177 other countries);
- keep every feature: ledger, invoicing, bank, matching payments to invoices, reports, SST, e-invoicing, CRM, contracts, fixed assets, budgets, analytics and the rest.

Expect roughly **6–9 months for 2–3 engineers** to reach full parity. Phase 1
(section 9) gives a usable product in about 8–10 weeks.

---

## 1. System overview

```
┌────────────────────────── Vue 3 client (chat-first) ──────────────────────────┐
│ Chat pane (main)  │  Cards: draft invoice, journal preview, SST-02, tables   │
│ Reports (side)    │  Firebase JS SDK → ID token on every request             │
└───────────────┬───────────────────────────────────────────────────────────────┘
                │ HTTPS: REST /v1/*, SSE /v1/agent/stream, WS (optional)
┌───────────────▼───────────────────────── Nest.js API ─────────────────────────┐
│ AuthGuard (firebase-admin) → TenantGuard (companyId + role) → Controllers      │
│                                                                                │
│  Command bus ◄── REST controllers                                              │
│      ▲     ◄── MCP server (/mcp, streamable HTTP, API key or OAuth)            │
│      └──── ◄── Agent runtime (LLM tool use, proposals, confirmations)          │
│                                                                                │
│  Domain modules: ledger, documents, contacts, tax, bank, matching, reporting,  │
│  einvoice (MyInvois), crm, contracts, assets, budgets, analytics, imports      │
│                                                                                │
│  BullMQ workers: MyInvois submit/poll, bank import, OCR, recurring invoices,    │
│                  report snapshots, audit export                                │
└──────┬──────────────────┬──────────────────┬───────────────────┬──────────────┘
       │                  │                  │                   │
   MongoDB RS         Redis (BullMQ,     S3 / MinIO          External APIs:
   (primary data)     rate limits)       (PDFs, receipts)    LHDN MyInvois, LLM API
```

The deployment on one VPS is a single `docker compose` file with these services:

- `api` (Nest), `worker` (the same image, run in worker mode);
- `mongo` (single-node replica set), `redis`, `minio`;
- `caddy` or `nginx` for TLS.

Back up with nightly `mongodump` to off-site object storage, plus MinIO bucket replication.

---

## 2. Nest.js module layout

```
src/
  main.ts                    // api mode | worker mode
  common/
    money/                   // Decimal helpers, rounding (half-up, 2dp, once per tax group)
    tenancy/                 // TenantContext (AsyncLocalStorage), companyId plugin
    auth/                    // FirebaseAuthGuard, ApiKeyGuard, RolesGuard, capabilities
    errors/                  // DomainRefusal(code, sentence) → HTTP 409/422, the agent sees the sentence
    idempotency/             // `ref` per company+command → stored result
    audit/                   // AuditService.record(actor, action, before, after)
  commands/                  // registry: name, zod schema, handler, capability, isWrite, needsConfirmation
  modules/
    identity/                // users, companies, members, invitations, API keys
    setup/                   // chart of accounts, journals, fiscal years, MY seed
    contacts/                // contacts, duplicates, merge, tax certificates (CJ(P) etc.)
    products/
    documents/               // quotes, orders, invoices, credit/debit notes, purchases
    ledger/                  // LedgerService: THE ONLY WRITER of entries + ledger_lines
    tax/                     // SST codes, postings, SST-02 compute, filings, freeze
    payments/
    bank/                    // bank accounts, statement import (CSV/camt/MT940), rules
    matching/                // reconciliations, suggestions, differences
    periods/                 // lock dates, month close, year close/reopen, FX revaluation
    reporting/               // TB, GL, journal book, aged, statements, cash, analysis
    analytics/               // axes, values, allocation of lines
    einvoice/                // MyInvois: build, sign, submit, poll, cancel, reject, QR, consolidated B2C
    attachments/             // S3, document reading (OCR + LLM extraction)
    sharing/                 // public share links for invoices
    crm/                     // activities, deals, pipeline, cards
    contracts/               // recurring billing, deadlines
    fixed-assets/            // register, depreciation runs (capital allowances: later)
    budgets/
    imports/                 // books import (trial balance, journal items) with mappings
    agent/                   // conversations, LLM runtime, proposals, tool adapters
    mcp/                     // MCP server exposing the command registry
```

### Command pattern (the backbone)

```ts
// commands/registry.ts
export interface CommandDef<I, O> {
  name: string;                 // 'post_document'
  description: string;          // written for an LLM: when to use, what it refuses
  input: z.ZodType<I>;          // → JSON Schema for MCP + agent tools + OpenAPI
  capability: Capability;       // 'documents.post'
  effect: 'read' | 'write' | 'irreversible'; // irreversible = post, cancel, pay, lock, file
  handler: (ctx: TenantContext, input: I) => Promise<O>;
}
```

- A REST controller is `POST /v1/companies/:cid/commands/:name` plus friendly
  resource routes (`POST /v1/companies/:cid/documents/:id/post`) that delegate
  to the same handler.
- The MCP server lists `registry.all()` as tools.
- The agent runtime gives the LLM the same list, filtered by the user's role
  and the conversation's mode.

---

## 3. Auth, tenancy and roles

**Flow:**

1. The Vue app signs in with Firebase (email link, Google or phone).
2. Each request sends `Authorization: Bearer <Firebase ID token>`.
3. `FirebaseAuthGuard` calls `admin.auth().verifyIdToken()`, then upserts
   `users {firebaseUid, email, name}`.
4. `TenantGuard` reads `:companyId` and loads `company_members {companyId, userId, role}`.
   It rejects the request with 404 (not 403) when the user is not a member,
   so the API does not reveal which companies exist.
5. `TenantContext` (AsyncLocalStorage) carries `{userId, companyId, role, actorKind: 'human'|'agent'|'api_key'}`.
6. A Mongoose plugin injects `companyId` into every query and every insert on
   tenant collections. A query without a tenant context throws. This replaces
   Ekwo's row level security (RLS).

**Roles** follow Ekwo's four presets plus capabilities:

| Role | Can |
|---|---|
| `owner` | everything, including members, autopilot and closing years |
| `accountant` | write: post, pay, match, file, lock periods |
| `client` | read, upload receipts, approve drafts |
| `viewer` | read only |

**API keys** are per company, hashed with SHA-256 and shown once. Each has a
role ceiling: a key can never hold more than its issuer. An optional
`autopilot` flag lets it post without approval. Keys are used by MCP clients
and integrations.

---

## 4. MongoDB data model

Every tenant collection carries `companyId` and `createdAt`/`updatedAt` with
the actor that made the change.

`_id` is an ObjectId, except where a business number is needed: document
numbers are separate fields, produced from `sequences`.

Validation:

- Mongoose schemas plus `$jsonSchema` validators on the collections that hold
  the money (`entries`, `ledger_lines`), as a second line of defence.

### 4.1 Identity

```js
users            { _id, firebaseUid (uniq), email, name, locale, preferences{} }
companies        { _id, name, legalName, ssmNumber, tin, sstNumber, tourismTaxNumber,
                   msicCode, activityDescription, address{line1..,city,postcode,state:'01'..'16'},
                   phone, email, baseCurrency:'MYR', fiscalYearStartMonth,
                   sst:{ registered:bool, effectiveFrom, filingPeriod:'bimonth', periodAnchorMonth },
                   einvoice:{ mode:'off'|'sandbox'|'production', clientId, certRef, phaseFrom },
                   agentPosting:'review'|'autopilot',
                   lockDate, taxLockDate, defaults:{ receivableAccountId, payableAccountId, ... },
                   logoKey, modules:['crm','contracts',...] }
company_members  { companyId, userId, role, invitedBy }                 uniq(companyId,userId)
invitations      { companyId, email, role, tokenHash, expiresAt, acceptedAt }
api_keys         { companyId, name, prefix, hash, role, autopilot, lastUsedAt, revokedAt }
```

### 4.2 Set-up data (the Malaysian seed, written fresh)

```js
accounts         { companyId, code:'2100', name, type: AccountType, reconcilable, active,
                   currency?, parentCode? }                              uniq(companyId,code)
  // AccountType: asset_cash, asset_receivable, asset_current, asset_non_current, asset_prepayment,
  //              liability_payable, liability_current, liability_non_current, equity, equity_unaffected,
  //              income, income_other, expense, expense_direct_cost, expense_depreciation, off_balance
  // Invariant: asset_receivable / liability_payable ⇒ reconcilable = true
journals         { companyId, code:'SAL'|'PUR'|'BNK'|'MISC'|'OPEN', name, type, defaultAccountId?,
                   bankAccountId? }
sequences        { companyId, key:'INV-2026', next:Int }   // findOneAndUpdate $inc inside txn
fiscal_years     { companyId, name:'FY2026', start, end, status:'open'|'closed'|'final', closedAt, closeEntryId }
taxes            { companyId, code:'MY-S-STD', name, kind:'sales_tax'|'service_tax', scope:'sale'|'purchase',
                   rate: Decimal128, treatment:'domestic'|'export'|'exempt'|'not_subject'|'import'|'imported_service',
                   recoverable:false, validFrom, validTo?, myinvoisTaxType:'01'|'02'|'06'|'E',
                   exemptionReason?, conditions?:['buyer_certificate'],
                   postings:{ invoice:[Posting], credit_note:[Posting] } }
  // Posting: { type:'base'|'tax', accountCode?, factor:100|-100, box?:'11a', boxFactor:100|-100 }
tax_report_boxes { code:'11a', name, kind:'base'|'tax'|'total', formula?, sequence }   // global, SST-02
```

The Malaysian seed is written in code (`setup/seed/my.ts`) from the primary
sources:

- **Accounts:** a ~140-account chart with 4-digit codes. SST payable is split
  across three posting accounts (output Sales Tax, output Service Tax,
  self-assessed imported service), plus a settlement account. Separate
  accounts for EPF, SOCSO, EIS and the HRD Corp levy.
- **Taxes:** 15 SST codes.
  - Sales side: Sales Tax 5 % / 10 %; Service Tax 6 % / 8 %; export 0 %; exempt.
  - Purchase side: the mirror codes, plus import and the raw-material
    exemption under a CJ(P) certificate.
- **No input-tax account.** SST on a purchase is a cost, booked with
  `tax_on_base`.

### 4.3 Parties and products

```js
contacts         { companyId, kind:'company'|'person', name, ref?, isCustomer, isSupplier,
                   tin, brn?, nric?, passport?, sstNumber?, email, phone,
                   address{..., state, country:'MY'}, currency:'MYR',
                   paymentTermsDays, receivableAccountId?, payableAccountId?,
                   bank:{ accountNo, bankCode }?, tags[], mergedInto? }
                   idx(companyId,name text), uniq(companyId,ref) sparse
contact_tax_certificates { companyId, contactId, kind:'CJ_P'|'schedule_A'|..., reference, from, to? }
contact_merges   { companyId, keptId, absorbedId, by, at }
products         { companyId, sku, name, kind:'goods'|'service', salePrice, purchasePrice,
                   saleTaxCode, purchaseTaxCode, incomeAccountCode, expenseAccountCode,
                   myinvoisClassification:'022', unitCode:'C62' }
```

### 4.4 Documents (the commercial layer, EN 16931 / UBL in shape)

```js
documents {
  companyId, kind:'quote'|'order'|'invoice'|'credit_note'|'debit_note'|'refund_note',
  direction:'sale'|'purchase', selfBilled:bool,
  status:'draft'|'approved'|'posted'|'cancelled',
  answer?:{ status:'accepted'|'declined', by, at },          // quotes/orders
  number?, ref?, contactId, contactSnapshot{},              // snapshot frozen at post
  issueDate, accountingDate, dueDate, currency, fxRate:Decimal128,
  lines:[{ _id, productId?, name, quantity, unitPrice, discountPct,
           accountCode, taxCodes:['MY-SVT-STD'], amountUntaxed(derived),
           contactId?, analytics:[{axis,value,pct}], attributes:{ myinvoisClassification? } }],
  taxSummary:[{ taxCode, base, amount }],                   // derived, rounded once per tax
  totals:{ untaxed, tax, total, paid, open },               // derived; paid/open from matching
  creditsDocumentId?, attachments:[attachmentId], entryId?,
  approval?:{ by, at, hash },                               // hash of the draft as approved
  einvoice?:{ status, uuid, longId, validatedAt, qrUrl, submissionId },
  dealId?, contractId?, notes, terms
}
idx(companyId,status,issueDate), uniq(companyId,kind,number) partial(number exists)
```

Lines are **embedded** in the document: they are always read and written
together, and a document has fewer than 1,000 lines.

### 4.5 The ledger (the accounting layer)

```js
entries {
  companyId, journalCode, number, date, ref?, narration,
  source:{ kind:'document'|'payment'|'bank'|'manual'|'closing'|'revaluation'|'import'|'depreciation', id },
  status:'posted'|'reversed', reversalOf?, reversedBy?,
  totalDebit, totalCredit,                 // must be equal (invariant)
  postedBy:{ kind:'human'|'agent'|'api_key', id }, postedAt
}
ledger_lines {                             // separate collection: one doc per line
  companyId, entryId, date, journalCode, accountCode, accountType,
  debit:Decimal128 (≥0), credit:Decimal128 (≥0),   // exactly one > 0
  currency, amountCurrency, fxRate,
  contactId?, documentId?, dateMaturity?,
  taxCode?, taxRole?:'base'|'tax', box?:'11a', boxAmount?,      // feeds SST-02
  reconcilable:bool, matchingId?, openAmount:Decimal128,        // maintained by MatchingService
  analytics:[{ axis, value, pct }], label
}
idx(companyId,accountCode,date), idx(companyId,contactId,reconcilable,openAmount),
idx(companyId,box,date), idx(companyId,entryId)
```

Why `ledger_lines` is a separate collection:

- matching works line by line;
- report aggregations scan lines by account and date;
- per-line indexes are needed for receivables and payables.

`entries` and `ledger_lines` are always written together, in one transaction,
by `LedgerService`.

### 4.6 Payments, bank and matching

```js
payments         { companyId, direction:'in'|'out', date, amount, currency, bankAccountId,
                   contactId, method:'duitnow'|'fpx'|'transfer'|'cash'|'card'|'cheque',
                   allocations:[{documentId, amount}], entryId, ref }
bank_accounts    { companyId, name, bankCode:'MBBEMYKL', accountNo, currency, ledgerAccountCode,
                   journalCode, csvProfile?{ dateCol, amountCol, ..., dateFormat } }
bank_statements  { companyId, bankAccountId, source:'csv'|'camt053'|'mt940'|'api', fileKey,
                   from, to, openingBalance, closingBalance, importedBy }
bank_transactions{ companyId, bankAccountId, statementId, date, amount, currency, description,
                   counterpartyName, counterpartyAccount, reference, hash (dedupe),
                   status:'open'|'settled'|'ignored', entryId?, suggestedRuleId? }
                   uniq(companyId,bankAccountId,hash)
statement_rules  { companyId, match:{ descriptionRegex?, counterparty?, amountRange? },
                   action:{ accountCode, taxCode?, contactId? }, learnedFrom? }
reconciliations  { companyId, letter:'AA12', lines:[{ledgerLineId, amount}], differenceEntryId?,
                   reason?, at, by }
lines_left_unnamed { companyId, ledgerLineId, reason, by, at }
```

### 4.7 Periods, tax filings, FX

```js
period_locks     → companies.lockDate / taxLockDate + fiscal_years.status (checked in LedgerService)
tax_filings      { companyId, form:'SST-02'|'SST-02A', periodFrom, periodTo, dueDate,
                   status:'draft'|'prepared'|'filed'|'paid',
                   boxes:[{code, amount}], hash, preparedBy, preparedAt,
                   filedAt?, filedRef?, settlementEntryId? }
currency_rates   { companyId?, currency, date, rate, source:'BNM'|'manual' }   // companyId null = global
currency_revaluations { companyId, date, currency, rate, entryId }
```

### 4.8 E-invoicing (MyInvois)

```js
einvoice_submissions {
  companyId, documentId, kind:'single'|'consolidated_b2c', environment:'sandbox'|'production',
  payload (UBL JSON), payloadHash, signedAt,
  lhdnSubmissionUid, lhdnUuid, longId, status:'submitted'|'valid'|'invalid'|'cancelled'|'rejected',
  validatedAt, validationErrors[], qrUrl, cancelDeadline (validatedAt + 72h),
  history:[{status, at, detail}]
}
einvoice_credentials { companyId, clientId, clientSecretRef (KMS/secret store), certificateRef }
```

### 4.9 Modules

```js
crm_activities   { companyId, contactId, kind:'note'|'call'|'meeting'|'email_in'|'email_out', at, body, source, sourceRef }
crm_deals        { companyId, contactId, title, amount, stage, pipeline, expectedClose, documentIds[] }
contracts        { companyId, contactId, lines[], cadence:'monthly'|'quarterly'|'yearly', nextIssueOn, endOn, status }
fixed_assets     { companyId, name, category, acquisitionDate, cost, method:'straight_line'|'declining',
                   usefulLifeMonths, residual, accounts:{asset,accumulated,expense}, schedule[] , disposedAt? }
budgets          { companyId, name, fiscalYear, lines:[{accountCode, analytics?, months:[12]}] }
analytic_axes    { companyId, code:'PROJECT', name }   analytic_values { companyId, axis, code, name }
book_imports     { companyId, source, mapping, status, stats, entryIds[] }
attachments      { companyId, key, filename, mime, size, sha256, documentId?, extracted?{...}, by }
document_shares  { companyId, documentId, tokenHash, expiresAt, views, revokedAt }
audit_log        { companyId, actor{kind,id}, action, target{coll,id}, before?, after?, at, conversationId? }
idempotency      { companyId, command, ref, resultId, at }   uniq(companyId,command,ref)
```

### 4.10 The AI layer

```js
conversations    { companyId, userId, title, mode:'review'|'autopilot', createdAt, lastMessageAt }
messages         { companyId, conversationId, role:'user'|'assistant'|'tool',
                   content (text + blocks), cards:[Card], toolCalls:[{name,input,resultRef}], tokens }
proposals        { companyId, conversationId, command, input, preview (dry-run result),
                   status:'pending'|'confirmed'|'rejected'|'expired', decidedBy, decidedAt, resultRef }
agent_memory     { companyId, key, value, source }   // e.g. "rent goes to 6100, supplier X is always MY-P-SVT-STD"
```

---

## 5. Domain rules (Ekwo's database rules, now in code)

All of these are implemented in `LedgerService` and its collaborators, run
inside a `session.withTransaction()`, and covered by unit tests plus
property-based tests (fast-check).

1. **Amounts are never negative.** Each line has debit ≥ 0 and credit ≥ 0, and
   exactly one is > 0. A reversal flips the side.
2. **Entries balance.** Σdebit = Σcredit to the cent. Otherwise the write is
   refused with `entry_unbalanced`.
3. **Totals are derived.** Document totals, tax summary, `paid` and `open` are
   recomputed by the service; client input for them is ignored.
4. **Locks.** No write dated on or before `lockDate`, or inside a closed year.
   No tax-bearing line on or before `taxLockDate`. Matching is still allowed
   after a lock. A `final` year is never reopened.
5. **Receivable and payable accounts are always reconcilable.**
6. **Tenancy.** `companyId` is on every query (Mongoose plugin) and every role
   is checked against the command's capability.
7. **Posted means immutable.** A posted document or entry cannot be edited; it
   is corrected by a credit note or a reversal entry.
8. **Numbering.** Numbers are sequential and gapless per journal and year,
   taken from `sequences` inside the posting transaction.
9. **Tax validity.** A tax code must be valid on the accounting date. A code
   with `conditions: buyer_certificate` requires a valid certificate for the
   contact.
10. **Agent posting.** In `review` mode, an irreversible command by an agent is
    refused (`approval_required`) unless the document carries an `approval`
    whose hash matches the current draft.
11. **Idempotency.** A repeated `ref` returns the first result.

### Posting a document (port of `post_document()`)

1. Refuse if the document is posted, cancelled, empty, or a quote or order.
2. Check every tax code is valid on `accountingDate`, and every certificate condition is met.
3. Check the period is open (rule 4).
4. Base lines: one per (account, tax set), with box and boxAmount from the base posting.
5. Tax lines: group the base per tax, round once, then for each posting:
   - `tax`: book to the posting's account, on the same side as the base, or on
     the opposite side when the factor is −100;
   - `tax_on_base` (non-recoverable SST): add the tax to the cost line's account.
6. Counterpart line: receivable or payable = −Σ everything else, with the
   contact and `dateMaturity`.
7. Assert the counterpart equals the document total within RM0.005; otherwise refuse.
8. Allocate the number, write the entry and its lines, set `document.status = posted`
   and `entryId`, and write the audit log. All of this in one transaction.

`dryRun: true` runs steps 1–7 and returns the journal preview, which the
agent shows as a card.

### SST-02

`computeSst02(from, to)` aggregates `ledger_lines` with `box` in the range,
grouped by box, and applies the formula boxes (the tax amounts at 5 %, 10 %,
6 % and 8 %, and the total).

`prepareFiling()` freezes the boxes into `tax_filings`, records a hash, and
sets `taxLockDate` once the user confirms.

`settleFiling()` posts output SST (accounts 2100, 2101) to the settlement
account. SST-02A, for imported services, is a second form: it clears
account 2102.

---

## 6. AI-first: agent runtime and chat UX

### 6.1 Principles, carried over from Ekwo's AGENTS.md

- **The agent drafts; the human confirms** every post, cancel, payment, lock or
  filing, unless the company is in autopilot mode.
- **The agent never invents** a tax code, rate or account. It uses
  `list_accounts` and `list_taxes`. When a case is not covered, it says so and
  suggests the accountant.
- **Refusals are sentences.** A `DomainRefusal` goes back to the LLM verbatim,
  and the LLM must not work around it.
- **The agent is not an accountant.** It never claims a return is compliant;
  the user files.

### 6.2 Runtime

```
POST /v1/companies/:cid/agent/conversations/:id/messages   (SSE stream back)
  1. Load conversation, last N messages, agent_memory, company profile.
  2. System prompt = role + Malaysian rules summary + company facts + tool rules.
  3. Tools = registry filtered by role & mode, as LLM tool definitions.
  4. Loop: LLM → tool_use →
        effect=read        → run, return result (truncated / summarized for tokens)
        effect=write       → run (drafts, contacts, notes), return result
        effect=irreversible→ run dryRun, store `proposal`, return
                             {status:'awaiting_confirmation', proposalId, preview}
     → stream text deltas + card events to client.
  5. User clicks Confirm on the card → POST /proposals/:id/confirm
        → re-check hash of draft, execute command as the human (actor=human,
          via=agent proposal), append tool result to conversation, resume LLM.
```

- **Models:** a capable model for the main loop, and a cheaper, faster one for
  classification, OCR extraction and the matching of bank lines.
- **Document reading:** the user drops a PDF or photo in the chat; it goes to
  storage, then OCR and LLM extraction. The extracted supplier, TIN, lines,
  SST and total are checked by arithmetic, then the agent creates a draft
  purchase and shows its card.

### 6.3 Card types (Vue components rendered from `messages.cards`)

| Card | Shows | Actions |
|---|---|---|
| `DocumentDraft` | header, lines, SST, totals | Edit inline · Approve · Post |
| `JournalPreview` | dry-run debit/credit table | Confirm · Cancel |
| `PaymentMatch` | bank line ↔ suggested invoices | Accept · Pick other |
| `Sst02Preview` | boxes 11a–19, the amount payable, due date | Freeze · Download |
| `EinvoiceStatus` | UIN, QR, 72-hour countdown | Cancel (within the window) |
| `ReportTable` | TB, GL, aged, P&L, BS slice | Open full report · Export CSV/PDF |
| `Chart` | cash runway, revenue trend | Open in Reports |
| `Question` | the agent asks a choice (account, tax code) | option buttons |

**Reports** (secondary navigation) are plain pages over the same read
commands: dashboard, trial balance, general ledger, journal, aged
receivables/payables, P&L, balance sheet, cash flow, SST-02 history, e-invoice
log, budgets vs actual, analytics by project.

### 6.4 Agent tool catalogue (equal to the REST and MCP surface)

**Read:**
- `company_profile`, `list_accounts`, `list_taxes`, `search_contacts`
  (`with_balance`), `contact_statement`, `list_documents`, `get_document`;
- `trial_balance`, `general_ledger`, `journal_book`, `aged_balance`,
  `owed_on_documents`, `financial_statement` (BS/IS), `financial_analysis`
  (runway, DSO/DPO, margins), `cash_position`;
- `sst02_compute`, `instalment_plan`, `list_bank_transactions`,
  `suggest_matches`, `suggest_line_contacts`, `suggest_duplicate_contacts`;
- `analytic_report`, `budget_vs_actual`, `crm_search`, `crm_board`,
  `contracts_deadlines`, `fixed_asset_schedule`, `einvoice_status`.

**Write** (drafts and reversible changes):
- `create_contact`, `update_contact`, `merge_contacts` (proposal),
  `record_tax_certificate`, `create_product`;
- `create_document`, `update_document`, `accept_document` /
  `decline_document`, `attach_file`;
- `create_bank_rule`, `set_line_contact`, `set_document_analytics`;
- `crm_log_activity`, `crm_move_deal`, `create_contract`, `share_document`,
  `remember` (agent memory).

**Irreversible** (always a proposal in review mode):
- `post_document`, `cancel_document`, `record_payment`,
  `settle_bank_transaction`, `reconcile_many`, `reconcile_with_difference`;
- `lock_period`, `close_fiscal_year`, `reopen_fiscal_year`;
- `sst02_prepare_filing`, `sst02_settle`, `set_closing_rate`;
- `einvoice_submit`, `einvoice_cancel`, `einvoice_reject`,
  `contracts_issue_due`, `import_books` (commit), `post_depreciation`.

---

## 7. Malaysia-specific features

| Area | Scope |
|---|---|
| **SST** | 15 codes. Bimonthly SST-02 with its due date (last day of the following month). SST-02A for imported services. Registration-threshold watch (a 12-month rolling total of taxable sales against RM500k / RM1m / RM1.5m by group). Service Tax groups added after the 2025 expansion: one code per group when needed. |
| **MyInvois** | Build UBL 2.1 JSON (`@ekwo-ai/myinvois`, MIT) → sign (XAdES with an MCMC-licensed certificate; keys in a secret store) → OAuth to LHDN → submit → poll `getDocument` → store UIN, longId, QR link → print the QR on the PDF. 72-hour cancel/reject window. TIN validation API on contact create. **Consolidated B2C e-invoice** at month end (within 7 days). Self-billed documents for foreign suppliers. Sandbox and production per company. Phase dates and the exemption threshold kept as config. |
| **Identifiers** | TIN, BRN (SSM 12-digit), NRIC, passport, SST number, tourism tax number, MSIC code, state codes 01–16. |
| **Banks** | CSV profiles for Maybank, CIMB, Public Bank, RHB, Hong Leong, AmBank, Bank Islam (stored per bank account). DuitNow and FPX as payment methods. Rule learning from past settlements. |
| **FX** | Bank Negara Malaysia reference rates as the global rate source; year-end revaluation of open foreign-currency items. |
| **Statements** | Balance sheet and income statement in MFRS/MPERS-style groupings. Closing to retained earnings. |
| **Later** | Payroll (EPF, SOCSO, EIS, PCB/MTD, HRD Corp), corporate income tax (Form C, CP204), withholding tax (s.107A/109), a Bahasa Malaysia UI. |

---

## 8. API conventions

- Base path: `/v1/companies/:companyId/...`, plus `/v1/me` and `/v1/companies`.
- Every command is also available at `POST /v1/companies/:cid/commands/:name`.
  The resource routes are thin aliases.
- Amounts are decimal strings. Dates are `YYYY-MM-DD`. Timestamps are ISO with an offset.
- `ref` on every create makes the call idempotent. `?dryRun=true` on posting
  commands returns the preview.
- Errors: `409 {code:'period_locked', message:'The period up to 2026-06-30 is locked…', details}`.
  The agent sees `message`.
- Reports with no dates default to the current fiscal year to date, and echo
  back the period they read.
- The OpenAPI spec is generated from the zod schemas (`@anatine/zod-openapi`
  or `nestjs-zod`).
- MCP is served at `/mcp` (streamable HTTP), authenticated with an API key or
  an OAuth flow that uses Firebase sign-in. It exposes the same registry.
- Webhooks (outbound): `document.posted`, `einvoice.validated`,
  `bank.imported`, `filing.prepared`.

---

## 9. Delivery plan

| Phase | Weeks | Ships |
|---|---|---|
| **0. Foundation** | 1–2 | Monorepo (Nest api, Vue web, shared zod package), docker compose, Mongo replica set, Firebase guard, tenancy plugin, command registry, audit, idempotency, MY seed (accounts, journals, taxes, SST-02 boxes). |
| **1. Ledger core** | 3–6 | Contacts, products, documents (all kinds), `LedgerService` with posting, cancel/reversal, credit notes, numbering, locks; TB, GL, journal, aged, BS/IS. **Port Ekwo's posting and lock tests as the spec**, plus a golden Malaysian year (invoice → post → pay → match → SST-02 to the cent). |
| **2. Agent + chat** | 5–9 | Agent runtime, proposals, SSE, Vue chat with cards, receipt OCR → draft purchase, agent memory, MCP endpoint, API keys. |
| **3. Money flows** | 8–12 | Payments, bank import (CSV profiles, camt.053), statement rules, matching (suggestions, many-to-many, differences), settle from statement, FX rates and revaluation. |
| **4. SST + closing** | 11–14 | SST-02 compute, prepare and settle, SST-02A, threshold watch, month close, year close and reopen, final close. |
| **5. MyInvois** | 13–18 | Sandbox first: sign, submit, poll, cancel, reject, QR on PDF, consolidated B2C, self-billed, TIN validation. Then production certification. |
| **6. Modules** | 18–30 | CRM, contracts and recurring billing, fixed assets and depreciation, budgets, analytics axes, books import (trial balance, journal items), share links, financial analysis, webhooks. |

---

## 10. Risks

- **Integrity without the database enforcing it.** Mitigated by the single
  write path, transactions, `$jsonSchema` validators on `ledger_lines`, and a
  nightly invariant job: every entry balances, the trial balance sums to zero,
  and document open amounts equal the open amounts of their lines. It alerts
  on drift.
- **Report performance on MongoDB.** Use compound indexes on `ledger_lines`,
  and monthly balance snapshots per account (`account_balances`, rebuilt on
  post or reversal) for the trial balance and balance sheet over long ranges.
- **Tax correctness.** Have a Malaysian chartered accountant review the SST
  codes, the SST-02 mapping and the MyInvois mappings before launch. Never
  market the product as "compliant" or "certified".
- **LLM cost and latency.** Cache the system prompt and tool definitions;
  summarize long tool results; use the cheap model for extraction and matching.
- **Data protection.** Malaysia's PDPA: encryption at rest on the VPS disk and
  backups, secrets in a vault, and a per-company audit export.
