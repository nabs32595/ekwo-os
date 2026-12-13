# Brief: Nady rebuild on the Ekwo OS accounting engine (prototype)

Context for a new session. Everything below was decided or verified in an earlier session; items marked **OPEN** are not decided yet.

## 1. What we are building

- **Nady**: a Malaysian, AI-first SaaS for SMEs. Direction: *"the AI does the books for Malaysian SMEs"* (sales, purchases, bank, SST, month close, accountant inside).
- Decision: **full rebuild** of the old Nady backend (Express + MongoDB, which got bloated). New backend uses **Ekwo OS** (open source, AGPL-3.0, https://github.com/Ekwo-ai/ekwo-os, npm `ekwo-os`) **unmodified, as the accounting engine**.
- **First prototype scope (simplest):** sign up → pick plan and pay (Stripe) → add a customer → create an invoice → issue it → email it to the customer (with PDF + link) → **public invoice page** (no login) showing what is owed. Nothing else (no quotes, receipts, reminders yet). **No CHIP integration yet**: online payment of invoices comes later; the design keeps room for it (section 12).
- **OPEN:** add "upload a receipt photo → AI draft → confirm → posted" to the prototype, to test the "AI does the books" promise early.

## 2. Stack (decided)

| Part | Choice |
|---|---|
| Backend | **Express.js running on Bun** (JavaScript, not Node.js). No Nest.js. |
| Frontend | **Vue 3 + Vite, Tailwind CSS, Pinia, Firebase JS SDK** (separate app), AI-chat-first UI |
| Database | **One PostgreSQL 16 database only. No MongoDB, no Redis.** DB driver: `pg`. |
| Accounting engine | **Ekwo OS 0.34.0**, pinned exactly, as SQL inside Postgres (schema `ekwo`) |
| Auth | **Firebase Auth** for login in the frontend; **firebase-admin** in the backend verifies the ID token on every request |
| Subscriptions | **Stripe** (monthly / yearly plans) |
| Customer payments on invoices | **None in the prototype.** CHIP comes later (section 12). |
| Background jobs | **pg-boss** (queue stored in Postgres) |
| Email | **Hostinger email** over SMTP, sent with `nodemailer` |
| PDF | `@ekwo-ai/invoice-pdf` (MIT), `renderInvoicePdf()` |
| Permissions library | **No CASL.** Postgres enforces; a ~20-line shared helper in Express and Vue. |
| Hosting | **Hostinger VPS**: **Caddy** (HTTPS + static Vue files + reverse proxy) → Bun (Express API + pg-boss worker) → Postgres (localhost only) |
| Deployment | `deploy/deploy.sh` in the main project folder: builds, then SSHes into the VPS and deploys frontend and backend (section 13) |

**Verified on Bun 1.4.4** (test run against Ekwo on Postgres 16): Express + `pg` with the `asUser` pattern returned invoices from `ekwo.document_header`; pg-boss created a queue and delivered a job; `firebase-admin`, `nodemailer` and `@ekwo-ai/invoice-pdf` import and load; the Ekwo CLI runs on Bun (`migrate`, `doctor` → "No problems"). Not yet verified on Bun: `firebase-admin` `verifyIdToken` against a real project, an actual SMTP send, an actual PDF render — check these in the first build.

## 3. How Ekwo works (verified facts)

- Ekwo is **not a framework or server**: it is ~86k lines of SQL/PL-pgSQL — tables, ~765 functions, triggers, row-level security (RLS) policies, views — that live **inside Postgres**. All accounting rules (double entry, balanced entries, numbering, SST, locks, tenant isolation, roles) are enforced by the database. Express only *calls* it with short SQL (`select ekwo.post_document($1)`); it never computes accounting.
- Core tables live in schema **`ekwo`**; optional modules in their own schemas (`einvoicing`, `contracts`, `crm`, `fixed_assets`, `budgets`, `consolidation`, `tax`).
- Errors are raised as **`code: sentence`** (e.g. `period_locked: …`, `entry_unbalanced: …`). Map the code to HTTP 4xx; never work around a refusal.
- **Runs on plain Postgres 16 without Supabase** (tested): apply an auth shim first (`auth` schema with `auth.users(id, email)`, `auth.uid()` reading `request.jwt.claims.sub`, `auth.jwt()`, roles `anon`, `authenticated`, `service_role`, `authenticator`). Base it on Ekwo's `tests/helpers/supabase-shim.sql` (~100 lines, marked test-only — our copy is ours to own).
- **Install, no clone needed:** the npm package `ekwo-os` carries all migrations and seeds. Add it to `api/package.json` as an exact devDependency (`"ekwo-os": "0.34.0"`) and run its `ekwo` command with Bun:
  ```sh
  psql "$ADMIN_URL" -f sql/00-auth-shim.sql
  bunx --bun ekwo migrate --db-url "$ADMIN_URL" --yes   # 349 migrations + 56 module migrations, ~10 s
  psql "$ADMIN_URL" -c "insert into auth.users(id,email) values ('<uuid>','admin@…')"
  bunx --bun ekwo init --db-url "$ADMIN_URL" --no-company --admin-user-id <uuid> --org "Nady" --yes
  bunx --bun ekwo doctor --db-url "$ADMIN_URL"           # exit 0 = healthy
  ```
  (`--bun` makes it run on Bun even though the package declares Node; the CLI was tested on Bun. Installing Node on the server as a fallback for this one tool is acceptable.)
  `--no-modules` on migrate skips optional modules; `ekwo module migrate einvoicing` adds one. `init`/`migrate` print Supabase dashboard advice ("expose schema ekwo", "turn off self sign-up") — not applicable, ignore.
- **Multi-tenant (shared instance):** the admin runs `select ekwo.share_instance(1)` once; then any signed-in user can `select ekwo.create_company('Name','MY','MYR')` and becomes its owner. RLS hides other tenants. Ekwo's instance admin **cannot** read a company's books unless invited.
- **Upgrades:** forward-only. Read release notes → bump pinned version → on staging (copy of prod) `ekwo migrate` + `ekwo doctor` + our tests → prod: backup, migrate, doctor, then deploy Express. Pack upgrades are per company: `ekwo pack status` / `ekwo pack upgrade "<company>" --apply`.

### Calling Ekwo from Express (the pattern)

```js
// db/ekwo.js — one transaction "as this person"
async function asUser(ekwoUserId, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("select set_config('request.jwt.claims', $1, true)",
      [JSON.stringify({ sub: ekwoUserId, role: 'authenticated', email: userEmail /* needed by accept_invitation */ })]);
    await c.query("select set_config('search_path', 'ekwo, public', true)");
    await c.query('SET LOCAL ROLE authenticated');      // RLS applies from here
    const out = await fn(c); await c.query('COMMIT'); return out;
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}
// asAnon(fn): SET LOCAL ROLE anon (public invoice page only)
// asPlatform(fn): SET LOCAL ROLE nady_platform (SaaS tables)
```
Set `pg` type parsers so `numeric` (1700) and `date` (1082) stay strings. Amounts are **decimal strings** ("1500.00"), never floats or sen integers.

### Ekwo functions/views used by the prototype (verified)

| Need | Call |
|---|---|
| Create tenant company | `ekwo.create_company(p_name, p_country, p_currency_code, …)` → row (`.id`) |
| Customer | `insert into ekwo.contacts (company_id, name, contact_type, is_company, email)` — `contact_type` = `'customer'` |
| Draft invoice | `ekwo.create_document(p_document jsonb, p_lines jsonb)` → id. Header: `company_id, doc_type:'sale_invoice', contact_id, document_date, due_date, currency_code:'MYR', client_ref`. Line: `line_type:'product', name, quantity, unit_price` (strings), `account_id`, `tax_id` (nullable) |
| Issue (number + ledger) | `ekwo.post_document(id)` — number like `SAL-2026-0001`; writes Dr 1100 / Cr 4000 / Cr 2101 |
| List / show invoices | view `ekwo.document_header` (`security_invoker`, RLS applies): `document_id, company_id, doc_type, state, payment_state, number, document_date, due_date, buyer_id, buyer_name, amount_untaxed, amount_tax, amount_total, amount_paid, amount_residual, …` |
| Public link | `ekwo.share_document(p_document_id, p_expires_at)` → token returned once (only hash stored); `ekwo.shared_document(p_token)` is executable by **anon** → whole invoice + amount still owed, or null. Set the instance's `public_base_url`. |
| Payment (optional in the prototype: a manual "mark as paid" for a bank transfer; CHIP later) | insert into `ekwo.payments` (company, direction, payment_date, amount, currency_code, contact_id, journal_id, `client_ref`) then `ekwo.post_payment(id)`, matched to the invoice |
| Reports later | `trial_balance(company, from, to)`, `aged_balance(company, at, 'receivable'|'payable')`, `vat_return(company, from, to, report_code)` (SST-02), `financial_statement(…)`, `general_ledger(…)` |
| Idempotency | `client_ref` on documents and payments: a repeat returns the first, never a duplicate |

Look up account and tax ids by code per company: `ekwo.accounts.code`, `ekwo.taxes.code`.

### Malaysia pack (`packs/my`, v0.5.0, status **community = not reviewed**)

- Accounts: 1010 current account, 1040 cash in transit (card/DuitNow/CHIP settlements), 1100 trade receivables, 2000 trade payables, 2101 SST payable, 4000 sales.
- Sale tax codes: `MY-SVT-STD` (service 8%), `MY-SVT-FB` (service 6%), `MY-S-STD` (sales 10%), `MY-S-RED` (sales 5%), `MY-S-ZERO`, `MY-S-EXEMPT`, `MY-SVT-EXEMPT`. Seller not SST-registered → leave `tax_id` null (to be tested).
- Old Nady → Ekwo tax mapping: service-8→MY-SVT-STD, service-6→MY-SVT-FB, sales-10→MY-S-STD, sales-5→MY-S-RED, exempt→MY-SVT-EXEMPT/MY-S-EXEMPT.
- Gaps: no SST-02 file writer, SST-02A, service-tax group relief, withholding tax, payroll (EPF/SOCSO/EIS/PCB), corporate tax, Bahasa Malaysia labels. An accountant must review the pack before SST figures are relied on.
- Ekwo lacks: proforma, delivery order, receipt documents, whole-document discount, reminders, email sending, billing schedules, salesperson. These are built by us in schema `nady`.

## 4. Database layout (one Postgres database)

- **`ekwo`** (+ module schemas): Ekwo's, **never edited by us**.
- **`nady`**: everything of ours, two kinds of tables:
  - **platform tables** (SaaS, reachable only by role `nady_platform`): `users` (id = auth.users.id, firebase_uid, email, platform_role), `workspaces` (plan_code, status trialing/active/past_due/read_only/canceled), `workspace_companies`, `plans`, `plan_modules`, `subscriptions` (Stripe ids, interval, period end, seats), `usage`, `webhook_events` (unique event id), `platform_audit`; later `integrations` (CHIP / MyInvois creds, encrypted). Optional `saas_` prefix.
  - **tenant tables** (reachable by `authenticated`, RLS with `ekwo.has_capability(company_id, '…')` + plan check): prototype needs `sends` (email log), `role_templates`, `member_roles`; later `documents` (proforma/DO), `document_meta` (salesperson, discount input, proposal), `receipts`, `billing_schedules`, `schedule_items`, `reminders`, `chip_purchases`, `myinvois_submissions`, `ai_conversations`, `ai_messages`, `ai_actions`.
- **OPEN:** 2 schemas (`ekwo` + `nady`, as above) vs 3 (`platform` separate). Previous recommendation: 3 schemas managed with one migrations folder (safer by default); 2 is fine with these rules — default privileges revoked in `nady`, **RLS on every table**, platform tables have a policy only for `nady_platform`, and an automated test that fails if a platform table is reachable by `authenticated` or any table lacks RLS / tenant tables lack `company_id`.
- Our migrations: plain SQL, forward-only, own history table (`nady.schema_migrations`), tool like dbmate/node-pg-migrate. Deploy order: `ekwo migrate` → our migrations → `ekwo doctor` → start Express.
- pg-boss creates its own `pgboss` schema (10 tables in v12.41).
- Table count: Ekwo 131 with all modules (92 lean: core 84 + einvoicing 6 + auth 1 + migrations 1), ours ~20 at start, pg-boss 10.

### Database roles

```sql
create role nady_platform nologin;
create role nady_app login password '…' noinherit;     -- the ONLY login Express uses
grant authenticated, anon, nady_platform to nady_app;
create role support_ro login password '…' bypassrls;  -- humans, read-only, via SSH tunnel
alter role support_ro set default_transaction_read_only = on;
alter role support_ro set log_statement = 'all';
```
Never expose Postgres or PostgREST publicly. Vue only talks to Express.

Signup can be **one transaction**: as `nady_platform` insert `auth.users`, `nady.users`, `nady.workspaces`; as `authenticated` call `ekwo.create_company`; as `nady_platform` insert `workspace_companies`; commit.

## 5. Roles and permissions

- Postgres **login roles** only separate kinds of connection. All signed-in users run as `authenticated`; identity = JWT claim `sub`.
- **Ekwo capabilities** (strict, enforced in DB): 4 presets `owner`, `accountant`, `viewer`, `client`; 44 capabilities (`documents.read/write/post/share`, `payments.write`, `entries.read`, `members.manage`, `year_end.close`, …); per member `capabilities_granted` / `capabilities_revoked` (revoke wins). `ekwo.member_capabilities(company, user)` returns the effective set.
- Members join **only by invitation** on a shared instance (direct insert into `company_members` is refused, even for superuser): `ekwo.invite_member(company, email, role, capabilities_jsonb, interval)` → record with `.token`; invitee runs `ekwo.accept_invitation(token)` (claims must carry the invited email); revokes are then set by a member with `members.manage`: `update ekwo.company_members set capabilities_revoked = …`.
- Ekwo limits: `documents.read` covers **all** document types (sales and purchases); no "own records only"; no field hiding; only 4 preset names. → our **role templates** in `nady.role_templates` (name, ekwo preset, grants, revokes, `doc_types`, `own_records_only`, `hidden_fields`) + `nady.member_roles`, a view `nady.visible_documents` (security_invoker, joins `ekwo.document_header` with the template; Express lists documents only through it), and `nady.my_permissions(company)` → JSON.
- Our roles: Owner = `owner`; Admin = `accountant` + `members.manage`, `company.write`; Accountant = `accountant`; Sales = `viewer` + `documents.write`, `contacts.write` − ledger/payments/bank/tax/filings reads (keep `settings.read`), sales docs only, optionally own records. **OPEN:** may Sales issue (post) invoices or only draft?
- Tested: Sales saw all 3,000 invoices with buyer name and amount owed, could draft, was **refused posting**, saw 0 ledger lines / payments / trial balance rows, could not lock periods. Some refusals are generic RLS errors or 0 rows → Express checks capabilities first for clear messages.
- **API returns UI-ready permissions:** `GET /api/me/permissions` → `menus`, `actions` (`{allowed, reason: role|plan|state|period_locked, message, upgrade}`), `fields`, `scope`. Each record (invoice) carries its own `actions`. Vue: hide for `role`, disable + tooltip for `state`/`period_locked`, upgrade badge for `plan`. Endpoints still check (`need('documents.post')`) and Ekwo still refuses underneath.

## 6. Project layout and backend structure

One repository (the main project folder):

```
nady/
├─ api/                    Express on Bun
│  ├─ package.json         express, pg, pg-boss, firebase-admin, stripe, nodemailer, @ekwo-ai/invoice-pdf, zod; devDep ekwo-os 0.34.0 (exact)
│  ├─ src/
│  │  ├─ server.js         HTTP API (bun src/server.js)
│  │  ├─ worker.js         pg-boss workers (bun src/worker.js)
│  │  ├─ core/             db/ekwo.js (asUser/asAnon/asPlatform), firebase.js (firebase-admin), errors.js (code: → HTTP), queue.js (pg-boss), mail.js (nodemailer → Hostinger SMTP), logger.js
│  │  ├─ platform/         auth (signup, me, invites), workspaces, billing (Stripe + entitlements), admin
│  │  ├─ modules/          contacts, sales, (optional) payments; later products, receipts, chip, einvoice, purchases, bank, schedules, reminders, reports, books, agent
│  │  │                    each: routes.js, service.js, repo.js (the ONLY place with SQL), schema.js (zod)
│  │  ├─ jobs/             send-invoice-email (render PDF + send); later schedules, reminders, myinvois-poll
│  │  └─ webhooks/         stripe
│  └─ sql/                 00-auth-shim.sql, nady migrations (forward-only)
├─ web/                    Vue 3 + Vite + Tailwind + Pinia + Firebase JS SDK
│  ├─ src/stores/          Pinia: auth (Firebase user + ID token), workspace (company, plan, permissions), invoices, customers
│  ├─ src/pages/           Login, Signup, Plans, Invoices, InvoiceEdit, Customers, PublicInvoice (/i/:token, no login)
│  └─ src/lib/api.js       fetch wrapper: Authorization: Bearer <Firebase ID token>, x-company-id header
└─ deploy/
   ├─ deploy.sh            run from the laptop: build + SSH deploy (section 13)
   ├─ server-setup.sh      one-time VPS setup (section 13)
   ├─ Caddyfile
   ├─ nady-api.service     systemd unit: bun src/server.js
   └─ nady-worker.service  systemd unit: bun src/worker.js
```
Rules: SQL only in `repo.js`; the AI agent calls the same services as routes; modules don't read each other's tables. Request check order: Firebase ID token (verified by `firebase-admin`) → user → workspace subscription + plan module → `asUser` → Postgres RLS/capabilities.

Email: `nodemailer` with the Hostinger mailbox's SMTP settings from hPanel (typically `smtp.hostinger.com`, port 465 SSL; confirm in hPanel). Credentials only in the server `.env`. Check the plan's daily sending limit, and set SPF, DKIM and DMARC on the sending domain so invoices don't land in spam.

## 7. Prototype endpoints

| Method & path | Who | Does |
|---|---|---|
| `POST /api/signup` | Firebase user | user + workspace + Ekwo company (one transaction) |
| `GET /api/me` / `GET /api/me/permissions` | logged in | user, workspace, plan, usage / UI permissions |
| `POST /api/billing/checkout` | owner | Stripe Checkout URL (month/year) |
| `POST /api/billing/portal` | owner | Stripe portal URL |
| `GET/POST /api/customers` | member | list / add customer |
| `GET/POST /api/invoices`, `GET /api/invoices/:id` | member | list (via view) / create draft / show |
| `POST /api/invoices/:id/send` | `documents.post` | post → share → queue the email job → log usage |
| `POST /api/invoices/:id/resend` | `documents.share` | queue the email job again (never posts again) |
| `POST /api/invoices/:id/payments` (optional) | `payments.write` | manual "mark as paid" for a bank transfer → `ekwo.payments` + `post_payment` |
| `GET /api/public/invoices/:token` | anyone | `shared_document` as anon |
| `POST /webhooks/stripe` | Stripe | subscription status (checkout.session.completed, invoice.paid, invoice.payment_failed → past_due, customer.subscription.updated/deleted) |

Send flow: if posting fails nothing is sent; the email (PDF attached, link to `/i/<token>`) is sent by the pg-boss job `send-invoice-email`; if it fails the invoice stays posted, the job retries, and the UI offers resend (never post twice).

## 8. AI messages

Ekwo does **not** store chat messages. Its `audit_log` (append-only, nobody can edit) records changes and acts with `actor_id`, before/after JSON, and `document_posted_by_agent` (mode, session, approval) / `document_approved`. We store chats in `nady.ai_conversations`, `nady.ai_messages`, `nady.ai_actions` (proposed/confirmed/done, `ekwo_record_id`). Mark agent transactions with the `ekwo.agent` and `ekwo.agent_session` settings (session = conversation id) — verify exact values in Ekwo's `agent_mark()` docs. Confirm card = `ai_actions` row `proposed` → user confirms → `ekwo.approve_document()` → post (company `agent_posting` = `review` by default).

## 9. Capacity (benchmarked on plain PG16, 4 vCPU Xeon 2.1 GHz; the client was Node, but nearly all the time is spent inside Postgres, so Bun should give similar numbers — re-run on the Hostinger VPS)

Signup 141 ms median; create + post invoice 84 ms median; ~41–50 invoices/s at 5–10 concurrent; no slowdown up to 3,000 invoices in one company; list 50 invoices 2–3 ms; aged_balance 25 ms; trial_balance 32 ms; SST-02 16 ms. Disk ≈ 290 KB per tenant + ≈ 5 KB per invoice. Estimate: 2 vCPU VPS ≈ 1,000–3,000 DAU; 4 vCPU ≈ 3,000–8,000; 5,000–10,000 signups on 80 GB. First bottlenecks: PDF/email (use the job queue), then single server (backups: pgBackRest/WAL from day one).

## 10. Constraints and rules

- Never modify Ekwo's own files/migrations; contribute Malaysia pack fixes upstream. Don't use the "Ekwo" name or logo (trademark). AGPL: unmodified engine is fine; the `nady` schema calling Ekwo inside the same DB is a grey area → short legal check before launch.
- Never post, cancel, pay or lock without the user's explicit confirmation (agent = review mode). Never invent tax codes/rates; use pack codes. Never present the product as an accountant or say a return is compliant; the user files SST themselves.
- Never write secrets into the repo; the Postgres owner login is for migrations only.
- Support access: database tool over SSH with `support_ro` (read-only, logged); in the app, prefer the customer inviting support as `viewer` for 7 days.

## 11. Next steps

1. Decide the OPEN items (2 vs 3 schemas; receipt-photo feature in prototype; can Sales post).
2. Scaffold phase 1: `api/sql/00-auth-shim.sql`, `nady` migrations (platform tables, roles, isolation test), Express-on-Bun core (`asUser/asAnon/asPlatform`, errors, firebase-admin auth), signup + Stripe.
3. Invoice flow: customers, drafts, send (post + share + pg-boss job: PDF + Hostinger email), public page, optional manual payment.
4. Vue frontend (Tailwind, Pinia, Firebase JS SDK).
5. `deploy/` folder: one-time server setup, Caddyfile, systemd units, `deploy.sh`.

## 12. Later: CHIP (not in the prototype)

When CHIP is added: per-tenant brand + secret in `nady.integrations` (encrypted); `POST /api/public/invoices/:token/pay` creates a CHIP purchase for the amount still owed (read from the DB, never from the browser) with reference = Ekwo document id; `POST /webhooks/chip` verifies `X-Signature`, dedupes on the purchase id, records the payment with `client_ref` = purchase id → Dr 1040 cash in transit / Cr 1100 receivables; the later CHIP payout is settled from the bank statement with the fee as a separate line.

## 13. Hosting and deployment (Hostinger VPS + Caddy)

**Server (one Hostinger VPS, Ubuntu LTS):** Caddy, Bun, PostgreSQL 16 (listening on localhost only), a `nady` system user, firewall open on 22/80/443 only. Postgres and the API port are never exposed.

**Caddy** (automatic HTTPS via Let's Encrypt):

```
app.example.my {
    encode zstd gzip
    handle /api/*      { reverse_proxy 127.0.0.1:3000 }
    handle /webhooks/* { reverse_proxy 127.0.0.1:3000 }
    handle {
        root * /srv/nady/web
        try_files {path} /index.html      # Vue router (history mode), incl. /i/:token
        file_server
    }
}
```

**systemd units:** `nady-api.service` runs `bun src/server.js` in `/srv/nady/api` and `nady-worker.service` runs `bun src/worker.js`, both as user `nady`, with `EnvironmentFile=/srv/nady/api/.env`, `Restart=always`.

**`deploy/server-setup.sh`** (once, run on the VPS): install Caddy, Bun, PostgreSQL 16; create the `nady` user, `/srv/nady`, the database and roles (`nady_app`, `nady_platform`, `support_ro`); install the Caddyfile and systemd units; set up nightly backups (`pg_dump`, copied off the server) and later pgBackRest.

**`deploy/deploy.sh`** (run from the main project folder on the laptop):

1. Stop if the git working tree is dirty; record the commit hash.
2. Build the frontend: `cd web && bun install --frozen-lockfile && bun run build` (Vite → `web/dist`; Firebase web config from `web/.env.production`, which holds only public keys).
3. `rsync` `web/dist/` → `/srv/nady/web/` and `api/` (without `node_modules`, `.env`) → `/srv/nady/api/` over SSH (`SSH_HOST`, `SSH_USER`, key from the laptop's SSH agent; never a password in the script).
4. Over SSH on the server: `cd /srv/nady/api && bun install --frozen-lockfile --production`; take a fresh `pg_dump`; `bunx --bun ekwo migrate --yes`; apply `nady` migrations; `bunx --bun ekwo doctor` (stop the deploy if it fails); `sudo systemctl restart nady-api nady-worker`.
5. Health check: `curl -fsS https://app.example.my/api/health`; print the deployed commit.

Secrets (database URLs, Firebase service account, Stripe keys, Hostinger SMTP password) live only in `/srv/nady/api/.env` on the server, created by hand once; never in the repository or the deploy script.
