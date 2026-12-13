# Books at volume

Your reports stay fast as your books grow. This page shows how the schema
behaves with years of books in it, how that is checked, and what is still to be
measured.

`tests/load/` fills an instance with several companies and years of books, and
checks that the reads you rely on stay fast at that volume. The rest of
`tests/` books a handful of documents, and Postgres plans a handful of rows the
same way whatever the indexes are.

## What runs, and where

| | `tests/load/load.test.ts` | `scripts/e2e-supabase.mjs` with `EKWO_E2E_LOAD_DOCUMENTS` |
|---|---|---|
| Engine | PGlite — Postgres 17 compiled to WebAssembly | a real, throwaway Supabase project |
| Runs | on every push, with the rest of `npm test` | by hand, before a release |
| Asserts | **the shape of the query plans** | nothing about time; a path over budget is reported `OVER` |

Both read the same definitions: `scripts/load/books.mjs` makes the books and
`scripts/load/hot-paths.mjs` defines the reads and their budgets.

**The plan is the assertion, the clock is a report.** The shape of a plan over
deterministic data is stable, and it is what matters: a report that reads a
whole table costs what the instance holds, while one that uses an index costs
what the question asks. A time measured on a shared CI runner varies from run to
run, so it is reported and left out of the pass or fail. The tests assert *no
sequential scan of a large table* and leave the choice of index to Postgres, so
they pass unchanged across packs with very different charts.
[Decision 0060](decisions/0060-the-plan-is-the-assertion-the-clock-is-a-report.md)
has the reasoning.

## The books

Several companies, each with the same number of documents spread over five
financial years, 500 contacts, and a month of bank statement for the company
under test. The template year is posted by the engine itself from a country
pack's golden scenario, then copied to reach the volume, and the copy is
checked afterwards for balance and referential integrity. The data is
deterministic and contains no real names; the pack is a parameter,
`EKWO_LOAD_PACK`.

## The six paths

| Path | Call | Budget |
|---|---|---|
| General ledger of one account over a year | `general_ledger()` | 500 ms |
| Trial balance of a year | `trial_balance()` | 1 s |
| Aged receivables at year end | `aged_balance()` | 1 s |
| Tax return of one period | `vat_return()` | 1 s |
| Entries file of a whole year | `fec_lines()` | 5 s |
| Contact suggestions over a month of statement | `suggest_contacts()` | 5 s |

Each is called the way a client calls it, once as the database owner and once
as a signed-in member, so row level security is part of what is measured.

## Running it

```sh
npm test -- tests/load                      # 5 companies × 10 000 documents, as the CI does
EKWO_LOAD_PACK=us npm test -- tests/load    # another pack
EKWO_LOAD_DOCUMENTS=100000 EKWO_LOAD_COMPANIES=2 \
  EKWO_LOAD_REPORT=load-report.json npm test -- tests/load
```

The default takes about fifteen seconds on a laptop. The run prints one line
per path and caller, and writes a JSON report (`ekwo-load-report/1`) to
`EKWO_LOAD_REPORT` when that names a file: rows read, time, budget, and how
each large table was reached.

## Where it stands

All six paths reach the large tables through an index, as the owner and as a
member, and row level security costs a bounded number of capability checks per
statement, whatever the number of rows. Each of these is asserted, so a regression
fails the build.

### On a real project

Measured on 12 December 2026 with `scripts/e2e-supabase.mjs` and
`EKWO_E2E_LOAD_DOCUMENTS`, pack `be`, on a throwaway Supabase project in
`eu-central-1` (Postgres 17.12, session pooler, 3,000 IOPS gp3 disk), one
company, called from a laptop in Europe. Each figure is one call, so it
includes the round trip to the region.

| Path | Budget | 10,000 documents, owner over SQL | 10,000, member over PostgREST | 100,000 documents, owner over SQL | 100,000, member over PostgREST |
|---|---|---|---|---|---|
| `general_ledger()` | 500 ms | 318 ms | 367 ms | **3,172 ms** | **2,741 ms** |
| `trial_balance()` | 1 s | 196 ms | 298 ms | **1,488 ms** | **3,450 ms** |
| `aged_balance()` | 1 s | 174 ms | 176 ms | 761 ms | 787 ms |
| `vat_return()` | 1 s | 79 ms | 179 ms | 204 ms | 183 ms |
| `fec_lines()` | 5 s | 431 ms | 542 ms | **6,814 ms** | **7,300 ms** |
| `suggest_contacts()` | 5 s | 469 ms | **14,985 ms** | 3,139 ms | **78,517 ms** |

Figures in bold are over their budget. The 10,000-document run (120,000 ledger
lines) used the smallest compute size, Micro; the 100,000-document run
(1,200,000 ledger lines) used Medium.

What the run found:

- **At 10,000 documents eleven of the twelve reads are inside their budget**,
  on the smallest instance Supabase sells.
- **`suggest_contacts()` as a signed-in member is the one path to fix**: 15 s
  at 10,000 documents and 79 s at 100,000, against 0.5 s and 3.1 s for the
  owner over SQL. The two are called differently: the owner asks for the whole
  month in one statement, while a client over the API asks line by line, one
  HTTP call per statement line, one after the other. The figure is therefore
  a month of round trips plus the work of each call, and the run does not yet
  separate the two. A call that answers for a whole statement at once is the
  first thing to try.
- **At 100,000 documents the general ledger, the trial balance and the entries
  file are over budget for both callers**, by a factor of 1.4 to 6. A year of
  one account is 60,000 lines at that volume and the entries file 90,000; the
  budgets were set for the 10,000-document case and these three reads grow
  with the lines they return.
- **The Micro instance does not survive the 100,000-document fill.** The
  copy that multiplies the books took the database down on Micro, and the
  8 GB disk that comes with a new project went read-only once the write-ahead
  log grew. The fill needs Medium compute and a larger disk; on Medium it
  takes 111 s.
- A member reading through PostgREST receives at most 1,000 rows a call, the
  default of a hosted project, so the general ledger and the entries file are
  timed on their first page.

Still to be measured:

- **Sustained writes**: bulk posting, imports and the close of a large year.
- **Many companies rather than large ones**, at the scale of a firm with
  hundreds of clients.
- **The same reads from inside the region**, to separate the network from the
  database.
