# `docs/releasing.md` — how a release is cut

A release of Ekwo OS is one tag that carries the migrations, the country packs
and the npm packages together. Every release moves forward: a migration, once
run on a database, stays applied, and a client decides what to do from the
version the database answers with.

The criteria for `1.0.0` — what the 1.x line promises and the proofs required
before the tag — are in [`road-to-1.0.md`](road-to-1.0.md).

## What has to move

Each step below fails a test or the build when it is skipped, so a release
that reaches the tag is complete.

1. **The schema version.** A migration
   `supabase/migrations/<YYYYMMDDHHMMSS>_schema_version_<x_y_z>.sql` that
   redefines `ekwo_schema_version()` to return the new number, and does nothing
   else. Bump it when the release adds anything a package reads — a table, a
   column, a function. `tests/cli/schema-version.test.ts` carries the numbers
   written out by hand; move them in the same commit.

2. **The package versions**, in every workspace manifest:

   ```sh
   npm version <x.y.z> --workspaces --include-workspace-root --no-git-tag-version
   npm install --package-lock-only
   npm ci     # this must pass before anything else is run
   ```

   Then check the dependency ranges between workspaces, `SERVER_VERSION` in
   `packages/mcp/src/server.ts` and `packages/mcp/server.json`; tests keep each
   equal to the manifest.

3. **The schema floor — left where it is, unless a migration is breaking.**
   `ekwo.schemaMin` in the manifests of `ekwo-os`, `@ekwo-ai/core` and
   `@ekwo-ai/mcp`, and `SCHEMA_MIN` in each package's `src/schema.ts`, is the
   oldest schema the packages still read. It is **not** the number of the
   release, and cutting a release does not move it: a project below the floor
   is shown nothing but "update", so a floor raised for nothing cuts off every
   project that has not migrated yet (26 October 2026, a project at 0.19.0
   locked out by a release that had only added a column and two functions).

   - **An additive migration** — a table, a column, a function, a right
     given — leaves the floor. What the packages read or call of it is named
     in `SCHEMA_FEATURES` (`packages/core/src/schema.ts`) under the version
     that introduced it: a read leaves the column out below that version, and
     a call is either taken the older way or refused by name
     (`schema_too_old_for`).
   - **A breaking migration** — a table or a column renamed or dropped, a
     function whose arguments or answer changed, a right taken away that a
     call relied on — is the only reason to raise it, and then to the version
     of that migration, never further. Say so in the changelog under
     **Changed**, naming the migration (see below).

   `tests/schema_floor.test.ts` is the proof: it builds a database from the
   tag `v<floor>` — its migrations, modules and seeds — and runs the reads of
   this release against it, as a member and over the MCP server. It needs the
   tags (`git fetch --tags`); the CI job `schema-floor` runs it with the full
   history. A release that breaks reading a project at the floor fails there,
   and is fixed in `SCHEMA_FEATURES` or by a floor raised on purpose.

4. **The changelog.** `[Unreleased]` becomes `## [x.y.z] — YYYY-MM-DD` under
   [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), with a fresh empty
   `[Unreleased]` above it. Read `git log` against it before closing the
   section. The schema is said in one line under **Changed** — "The schema is
   x.y.z (`<timestamp>`); the floor of the packages stays at a.b.c." — and a
   floor that rises gets its own entry: the new floor, the migration that is
   breaking and why, and that an installation runs `ekwo migrate` before
   upgrading the packages.

5. **The generated files.** `npm run docs:schema` and `npm run inventory`; the
   CI compares both with what the generators produce.

6. **The checks.**

   ```sh
   npm run typecheck && npm test && npm run build
   node scripts/check-no-private-data.mjs
   node packages/cli/dist/bin.js --version    # prints the new number
   ```

7. **The end-to-end run, against a real Supabase project.** The test suite
   runs on PGlite; this run covers what PGlite does not — the published binary
   over a pooler, PostgREST and its grants, real JWTs, a hosted project's roles
   and extensions, and a machine key read by PostgREST.

   ```sh
   npm run build
   npm run e2e:supabase                    # one country; see the variables below
   npm run e2e:supabase -- --multi-country # two companies in two countries
   ```

   It reads everything from the environment and writes no secret anywhere:
   `EKWO_DB_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`, `EKWO_E2E_COUNTRY` (required, so you choose the
   country and with it the chart), and where a pack needs them
   `EKWO_E2E_CHART`, `EKWO_E2E_LANGUAGE`, `EKWO_E2E_FISCAL_YEAR_START`,
   `EKWO_E2E_VAT_PERIOD`. **Set `EKWO_E2E_PREVIOUS=ekwo-os@<last tag>`** so the
   run upgrades an installation, which is what users actually do.
   `EKWO_E2E_LOAD_DOCUMENTS` adds the load paths of [`load.md`](load.md).

   Use an empty, throwaway project: the script installs, books and closes a
   year, and deletes nothing on its own. `--reset` empties it so a failed run
   can be replayed — on a throwaway project only. It runs by hand, outside the
   CI, because each run costs money and needs a project of its own. Run it with
   several packs, including ones with a non-calendar year and a non-monthly
   return.

   **The last run: 12 December 2026, on `main` after `0.34.0`** (293 socle
   migrations, pack `be` 1.27.0), on a throwaway project in `eu-central-1`
   (Postgres 17.12, session pooler `aws-0`), deleted afterwards, `--reset`
   between runs. BE (`default` chart, `fr`), upgraded in turn from every
   release published on npm, `0.4.1` to `0.34.0` — forty runs, one at a time:

   | Upgraded from | Migrations it held | Pending, applied by `ekwo migrate` | `ekwo migrate` | Pack `be` | Steps | Run |
   |---|---|---|---|---|---|---|
   | `0.4.1` | 116 | 233 | 175 s | 1.14.0 to 1.27.0 | 22, all green | 450 s |
   | `0.5.0` | 124 | 209 | 232 s | 1.15.0 to 1.27.0 | 22, all green | 538 s |
   | `0.6.0` | 126 | 207 | 188 s | 1.15.0 to 1.27.0 | 22, all green | 491 s |
   | `0.7.0` | 129 | 204 | 334 s | 1.15.0 to 1.27.0 | 22, all green | 627 s |
   | `0.8.0` | 136 | 196 | 186 s | 1.15.0 to 1.27.0 | 22, all green | 576 s |
   | `0.9.0` | 138 | 194 | 160 s | 1.15.0 to 1.27.0 | 22, all green | 470 s |
   | `0.10.0` | 145 | 185 | 171 s | 1.17.0 to 1.27.0 | 22, all green | 523 s |
   | `0.11.0` | 154 | 172 | 265 s | 1.17.0 to 1.27.0 | 22, all green | 622 s |
   | `0.11.1` | 156 | 170 | 279 s | 1.17.0 to 1.27.0 | 22, all green | 737 s |
   | `0.12.0` | 158 | 167 | 165 s | 1.18.0 to 1.27.0 | 22, all green | 700 s |
   | `0.12.1` | 162 | 163 | 387 s | 1.18.0 to 1.27.0 | 22, all green | 757 s |
   | `0.12.2` | 168 | 156 | 236 s | 1.18.0 to 1.27.0 | 22, all green | 658 s |
   | `0.13.0` | 174 | 150 | 179 s | 1.20.0 to 1.27.0 | 22, all green | 559 s |
   | `0.14.0`, built from its tag | 182 | 141 | 144 s | 1.21.0 to 1.27.0 | 22, all green | 480 s |
   | `0.15.0` | 192 | 129 | 174 s | 1.21.0 to 1.27.0 | 22, all green | 531 s |
   | `0.15.1` | 194 | 127 | 177 s | 1.21.0 to 1.27.0 | 22, all green | 620 s |
   | `0.16.0` | 196 | 124 | 145 s | 1.21.0 to 1.27.0 | 22, all green | 508 s |
   | `0.17.0` | 206 | 113 | 139 s | 1.21.0 to 1.27.0 | 22, all green | 504 s |
   | `0.18.0` | 207 | 112 | 165 s | 1.21.0 to 1.27.0 | 22, all green | 530 s |
   | `0.19.0` | 212 | 106 | 133 s | 1.22.0 to 1.27.0 | 22, all green | 490 s |
   | `0.20.0` | 216 | 102 | 132 s | 1.23.0 to 1.27.0 | 22, all green | 490 s |
   | `0.21.1` | 220 | 97 | 129 s | 1.23.0 to 1.27.0 | 22, all green | 535 s |
   | `0.21.2` | 221 | 96 | 131 s | 1.23.0 to 1.27.0 | 22, all green | 518 s |
   | `0.21.3` | 221 | 96 | 124 s | 1.23.0 to 1.27.0 | 22, all green | 511 s |
   | `0.22.0` | 223 | 94 | 128 s | 1.23.0 to 1.27.0 | 22, all green | 518 s |
   | `0.23.0` | 225 | 92 | 129 s | 1.23.0 to 1.27.0 | 22, all green | 541 s |
   | `0.24.0` | 227 | 90 | 121 s | 1.23.0 to 1.27.0 | 22, all green | 548 s |
   | `0.24.1` | 227 | 90 | 130 s | 1.23.0 to 1.27.0 | 22, all green | 544 s |
   | `0.25.0` | 236 | 78 | 125 s | 1.25.0 to 1.27.0 | 22, all green | 552 s |
   | `0.25.2` | 236 | 78 | 124 s | 1.25.0 to 1.27.0 | 22, all green | 552 s |
   | `0.26.0` | 245 | 60 | 118 s | 1.25.0 to 1.27.0 | 22, all green | 552 s |
   | `0.27.0` | 246 | 58 | 115 s | 1.25.0 to 1.27.0 | 22, all green | 548 s |
   | `0.28.0` | 266 | 29 | 101 s | 1.26.0 to 1.27.0 | 22, all green | 542 s |
   | `0.29.0` | 266 | 29 | 105 s | 1.26.0 to 1.27.0 | 22, all green | 549 s |
   | `0.30.0` | 268 | 27 | 106 s | 1.26.0 to 1.27.0 | 22, all green | 595 s |
   | `0.31.0` | 270 | 24 | 104 s | 1.26.0 to 1.27.0 | 22, all green | 540 s |
   | `0.32.0` | 276 | 18 | 103 s | 1.26.0 to 1.27.0 | 22, all green | 544 s |
   | `0.32.1` | 279 | 15 | 101 s | 1.26.0 to 1.27.0 | 22, all green | 550 s |
   | `0.33.0` | 284 | 10 | 101 s | 1.26.0 to 1.27.0 | 22, all green | 715 s |
   | `0.34.0` | 290 | 3 | 99 s | at 1.27.0 | 35, all green, with the load paths at 10,000 documents | 757 s |

   What the run found:

   - **Every published release upgrades to `main` in one `ekwo migrate`**, up
     to 233 migrations at once from `0.4.1`, and the installation then posts,
     declares, closes and re-opens a year.
   - **`ekwo-os@0.14.0` does not start from npm**: `@ekwo-ai/verifactu@0.14.0`
     was published without its `dist` directory, so the CLI stops on
     `ERR_MODULE_NOT_FOUND` before it reaches a database. An installation made
     from that release at the time upgrades like the others — the run above
     used a build of the `v0.14.0` tag. `0.15.0` carries the complete package.
   - **The script had stopped following the schema.** Its previous run was for
     `0.12.2`; since `0.22.0` the socle lives in its own schema, and the first
     run of the day stopped on a missing relation. The script now resolves the
     schema the way the CLI does, and sends it to PostgREST with each call,
     which needs that schema in the project's exposed schemas.
   - **A new project needs room for forty installs.** The smallest compute
     size and the 8 GB disk a project starts with went read-only part of the
     way; the runs above used Medium compute and a 30 GB disk.
   - `ekwo init` and its idempotent second run take about 100 s each on a
     hosted project, most of a run that upgrades a recent release.

   This run checks that each release installs, upgrades and then keeps books.
   It does not yet keep books under the previous release and compare the trial
   balance, the tax return and the statements across the upgrade, which proof
   B of [`road-to-1.0.md`](road-to-1.0.md) asks for. One pack ran, so the
   other kinds of tax, the non-calendar year and `--multi-country` of the
   October runs were not replayed. The load paths at 10,000 and 100,000
   documents are in [`load.md`](load.md#on-a-real-project).

   The run before, on 11 October 2026, for `0.12.2`, on a throwaway project
   in `eu-central-1` (Postgres 17.11, session pooler `aws-1`), deleted
   afterwards, `--reset` between runs. BE (`default` chart, `fr`), FR (`fr`),
   GB (year opening 1 April), EE (`et`), LU (`fr`, quarterly), SG, ZA
   (monthly), AR, CL and PL, each upgraded from `ekwo-os@0.12.1` on npm — 7
   migrations pending, applied by `ekwo migrate` in about 21 s: 22 steps
   each, all green, 141 to 148 s a run. FR moved its pack from 1.17.1 to
   1.17.2 on the way. MA (monthly) stopped at the purchase invoice: its pack
   0.2.0 puts its standard-rate taxes on the cash basis, and the script has
   no payment step yet — a fresh install of `0.12.1` stops at the same step,
   and the previous run passed only because it upgraded MA from 0.1.0. Then
   `--multi-country` with FR and ZW, `sb_publishable_…` as the anon key: 12
   steps, all green, 105 s. No load run.

   The run before, on 11 October 2026, for `0.12.1`, on a throwaway project in
   `eu-central-1` (Postgres 17.11, session pooler `aws-1`), deleted
   afterwards, `--reset` between runs. BE (`default` chart, `fr`), FR (`fr`),
   GB (year opening 1 April), EE (`et`), LU (`fr`, quarterly), SG, ZA
   (monthly), AR, CL, PL and MA (monthly), each upgraded from
   `ekwo-os@0.12.0` on npm — 4 migrations pending, applied by `ekwo migrate`
   in about 22 s: 22 steps each, all green, 146 to 163 s a run, the install
   of `0.12.0` alone about 70 s of it. PL moved its pack from 0.2.0 to 0.2.1
   and MA from 0.1.0 to 0.2.0 on the way. Then `--multi-country` with FR and
   ZW, `sb_publishable_…` as the anon key: 12 steps, all green, 106 s. No
   load run.

## Cutting it

1. Open a pull request with all of the above. The CI job *Migrations are
   additive* refuses a published migration that was modified or deleted.
2. Merge it.
3. Tag `main`, annotated, and push the tag:

   ```sh
   git tag -a v<x.y.z> -m "Ekwo OS v<x.y.z>"
   git push origin v<x.y.z>
   ```

   A tag is never moved and never deleted. It starts the **Release** workflow,
   see *npm* below.
4. Publish a GitHub Release on that tag, with the changelog section as its
   body.

## npm

The libraries are published as `@ekwo-ai/*` and the command line as `ekwo-os`
(installed, its binary is `ekwo`). Publishing comes with the tag, so every
version on npm is a version whose source can be read. The workflow
`.github/workflows/release.yml` publishes through npm **trusted publishing**
(GitHub OIDC, no npm token), with a **provenance** statement linking each
tarball to the commit and the run that built it.

### One-time setup, on npmjs.com

For each public package (the list is `npm run release:publish`; `npm run
release:check` names the ones still missing): open
`https://www.npmjs.com/package/<name>/access`, add a *Trusted Publisher* of
type **GitHub Actions** naming this repository and the workflow file
`release.yml`, with no environment. A package never published before is published once by hand
(`npm login --auth-type=web`, then `npm run release:publish -- --for-real` on
the tag) before its trusted publisher can be set.

### Releasing

Pushing the tag runs `npm ci`, `npm run release:check`, the typecheck, the build and
`npm run release:publish -- --for-real`. A version the registry already holds
is skipped, so a run that stopped half way is simply re-run. A package's npm
page then shows *Built and signed on GitHub Actions*, and
`npm audit signatures` verifies it.

**Dry run, on any branch**: *Actions → Release → Run workflow* with *Publish
for real* unticked, or locally `npm run build && npm run release:publish`. A
real publish needs a `v*` tag; the script refuses one from a pull request, a
dirty tree or an untagged HEAD, and publishes in dependency order.

## The MCP registry

`@ekwo-ai/mcp` is listed on the official MCP registry under `ai.ekwo/mcp`,
described by `packages/mcp/server.json`. The registry reads `mcpName` from the
**published** manifest, so this step comes after npm. The `ai.ekwo` namespace
is proved by a DNS TXT record on `ekwo.ai`. On every release, from
`packages/mcp`:

```sh
mcp-publisher validate
mcp-publisher login dns --domain ekwo.ai --private-key "$KEY"
mcp-publisher publish
```

`mcp-publisher` wants the 32-byte Ed25519 seed as 64 hex characters, while the
key is kept as a PKCS#8 PEM file. The seed is the last 32 bytes of the DER
body:

```sh
KEY=$(grep -v -- "-----" ~/.config/ekwo/ekwo-mcp-registry.pem | tr -d "\n" | base64 -d | tail -c 32 | xxd -p -c 64)
```

## After a release

`[Unreleased]` is empty and the next change starts a new section under it. A
published migration is never edited, not even a comment: it has run on
databases nobody here controls, and a correction is a new file.

## Names that change before 1.0

Ekwo keeps books in every country its packs cover — value added tax, goods and
services tax, sales tax, or none. A few names in the schema, the MCP server and
the command line still carry the vocabulary of value added tax, which is one
régime among several. They are renamed before 1.0 so that a name says what a
thing does in every country. This section announces the renames ahead of time:
every name below still works as it is today, and each row says what to call
once the rename ships.

### The policy

- **Breaking changes stop before the release candidate.** Every rename on this
  list ships, alias included, in a minor release of 0.x; `1.0.0-rc.1` carries
  the new names only, and from there the names are stable.
- **A renamed name keeps answering for at least one minor release.** The new
  name arrives in a release whose changelog lists the old one under
  *Deprecated*; the old one does the same thing until it is listed under
  *Removed*, at the earliest one minor release later and at the latest before
  `1.0.0-rc.1`. An MCP tool is registered under both names and says in its
  description which one to call; a SQL function keeps its former name as a
  wrapper over the new one; a column is kept in step with its successor; a
  command-line flag is accepted under both spellings.
- **The fixed assets module set the pattern.** Its tools were `assets_*` until
  0.10.0, answered under both names in 0.10.0, and are `fixed_assets_*` only
  from 0.11.0.

### The periodic tax return

`vat_return` computes the periodic return of every country — a VAT return, a
GST return, a sales tax return — from the boxes of the country's form. Its name
becomes `tax_return`.

| Today | Becomes | Where |
|---|---|---|
| `vat_return(company, from, to, …)` | `tax_return(company, from, to, …)` | SQL function, and the REST call `/rpc/vat_return` |
| `vat_return` | `tax_return` | MCP tool |
| `EkwoClient.vatReturn()`, type `VatReturnRow` | `EkwoClient.taxReturn()`, `TaxReturnRow` | `@ekwo-ai/core` |
| `--vat-period <cadence>` | `--return-period <cadence>`; `--filing-period <form>=<cadence>` is unchanged | `ekwo init` |
| refusal `unknown_vat_period` | `unknown_filing_period` | `ekwo init` |

The arguments, the result and what the function computes stay as they are.

### Tax numbers and tax categories

| Today | Becomes | Where |
|---|---|---|
| `companies.vat_number`, `contacts.vat_number` | `tax_number` | columns, and the `vat_number` field of `create_contact`, `search_contacts`, `update_company_profile`, `get_company` and `list_companies` |
| `--vat <number>` | `--tax-number <number>` | `ekwo contact add`, `ekwo contact list` |
| `country_defaults.vat_scheme` | `tax_number_scheme` | column: the electronic address scheme a party is reached by through its tax number |
| `taxes.vat_category`, `tax_templates.vat_category`, `document_lines.vat_category` | `tax_category` | columns: the category code of the e-invoicing standards (UNCL5305) |
| `document_lines.vat_rate` | `tax_rate` | column: the percentage frozen on the line when it is posted |
| `vatBalance`, type `DescribedVatBalance` | `taxBalance`, `DescribedTaxBalance` | `ekwo pack describe --json`, the command line's library |

### Words with one meaning

"Statement" names three things, and the periodic tax return goes by four
names ([`glossary.md`](glossary.md)). Each name below takes the word the
glossary gives the thing; the arguments, the results and what each computes
stay as they are.

| Today | Becomes | Where |
|---|---|---|
| `list_statements` | `list_financial_statements` | MCP tool |
| `ekwo statement` | `ekwo financial-statement` | command line |
| `contact_statement(company, contact, from, to)` | `statement_of_account(company, contact, from, to)` | SQL function, and the REST call `/rpc/contact_statement` |
| `contact_statement` | `statement_of_account` | MCP tool |
| `EkwoClient.contactStatement()`, type `ContactStatementRow` | `EkwoClient.statementOfAccount()`, `StatementOfAccountRow` | `@ekwo-ai/core` |
| `settle_from_statement(…)` | `settle_from_bank_statement(…)` | SQL function, and the REST call `/rpc/settle_from_statement` |
| `settle_from_statement` | `settle_from_bank_statement` | MCP tool |
| `tax_report_templates`, `tax_report_box_templates` | `tax_return_forms`, `tax_return_form_boxes` | tables: the forms of a tax return a pack declares |

`vat_return` becomes `tax_return`, above. `bank_statements`,
`import_bank_statement`, `financial_statement` and `tax_filings` already say
which thing they are, and stay.

### Former names already superseded

Two columns and one pack field have had a successor since 0.4.0 and are still
kept for older readers. They are removed before `1.0.0-rc.1`.

| Today | Read instead |
|---|---|
| `companies.vat_period` | `company_filing_periods`, one cadence per declaration of the company |
| `country_defaults.vat_period_default` | `tax_report_templates.period_default`, the cadence each form proposes |
| `defaults.vat_period` in a pack's `manifest.json` | `period_default` in the pack's `tax_report.json` |

### Names that stay

Some names belong to one region or one country because the thing they name
does. They stay as they are:

- `ec_sales_list` and `ec_sales_list()` produce the recapitulative statement of
  supplies inside the European Union, a declaration that exists there only;
  `territories.eu_vat_scope`, `eu_vat_from`, `eu_vat_to`, `vat_prefix`,
  `eu_vat_scope_of()` and `vat_prefix_of()` describe membership of the
  European Union's VAT area.
- `generate_fec` and `fec_lines()` write the *Fichier des Écritures
  Comptables*, a file format defined by one country, under its own name — as a
  bank statement reader is called `camt.053` or `coda`.
