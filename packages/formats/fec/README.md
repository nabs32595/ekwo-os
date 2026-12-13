# `@ekwo-ai/fec`

The French **FEC** — *fichier des écritures comptables* — in TypeScript, with
no dependencies.

Eighteen columns, in the order fixed by the arrêté du 29 juillet 2013 (art.
A. 47 A-1 du Livre des procédures fiscales). Give it ledger rows and it gives
you the file, the name the administration expects, and the list of what does
not add up.

```ts
import { checkFec, fecFileName, fromQueryRow, generateFec } from '@ekwo-ai/fec';

const lines = rows.map(fromQueryRow); // rows of a `fec_lines(...)` query
const violations = checkFec(lines);   // empty, or what an inspector reads first
const file = generateFec(lines);      // `|` separated, comma decimals, CRLF
const name = fecFileName('123456789', '2026-12-31'); // 123456789FEC20261231.txt
```

`FecQueryRow` is the row shape of the `fec_lines(company, from, to)` function of
[Ekwo OS](https://github.com/Ekwo-ai/ekwo-os), declared here so that nothing is
imported from it. Any book-keeping system that can produce those columns can
use this package; it reads no database and knows no accounting.

## The opening lines

A file that covers a whole financial year starts with its *à-nouveaux*: one
line per balance-sheet account, at the balance it carried on the last day of
the year before, on the opening journal and dated on the first day of the year.
This package does nothing special with them — they arrive as ordinary rows,
they carry one entry number of their own, and `checkFec` balances them like any
other entry.

Where they come from is the producer's business. In Ekwo OS they are computed
from the ledger rather than posted, and two of their properties are worth
knowing when you read a file:

- **An unclosed year still carries its result.** When the year before has not
  been closed, the difference between the balance-sheet lines is the result
  nobody has allocated yet, and it arrives as one more opening line on the
  balance-sheet account the close would have put it on. The file balances
  whether or not the meeting has happened.
- **The entries of a year-end close are not in the file of the year they
  close.** They would show the result twice — once in the ordinary movements,
  once on the balance sheet — so the income statement reads from the movements
  as it always did, and the result reaches the balance sheet in the opening
  lines of the year that follows.

An extract that is not a whole financial year gets no opening lines: it is an
extract of movements, and `fecFileName` is built from a year end.

## Writing the bytes

`generateFec()` returns a string; `encodeFec()` turns it into the bytes of the
file. Article A. 47 A-1 of the Livre des procédures fiscales lets the file be
in ASCII, ISO 8859-15 or EBCDIC, so ISO 8859-15 is the default:

```ts
import { encodeFec } from '@ekwo-ai/fec';

await writeFile(name, encodeFec(generateFec(lines)));          // ISO 8859-15
await writeFile(name, encodeFec(generateFec(lines), 'utf-8')); // when a reader asks for it
```

A dash, a curly quote or a thin space outside ISO 8859-15 — what a label typed
in a word processor carries — is written as its plain equivalent. Any other
character outside the set is refused by name, because a replacement would
change what the books say.

## Validated against

**The DGFiP's own tester could not run here.** *Test Compta Demat*, the
checker the Direction générale des finances publiques publishes for the FEC
([page of the tool](https://www.economie.gouv.fr/dgfip/outil-test-des-fichiers-des-ecritures-comptables-fec),
version 1.00.10b on 12 December 2026), is distributed for Windows only. Its
source, released under the CeCILL 2.1 licence (version 1_00_04, as
[mirrored on GitHub](https://github.com/pommedeterresautee/Test-Compta-Demat)),
is a Perl/Tk desktop application that loads the file into PostgreSQL through
a graphical dialogue, and does not run without one.

**So the file was checked against the specification**, on 12 December 2026:
article A. 47 A-1 of the Livre des procédures fiscales as
[BOI-CF-IOR-60-40-20](https://bofip.impots.gouv.fr/bofip/9028-PGP.html/identifiant%3DBOI-CF-IOR-60-40-20-20131213)
describes it, with the controls the tester's source applies to a flat file —
the name `<SIREN>FEC<AAAAMMJJ>.txt`, a tab or `|` separator, the eighteen
headers in order, the same number of fields on every line, `JournalCode`,
`EcritureNum`, `EcritureDate`, `CompteNum`, `EcritureLib`, `Debit`, `Credit`
and `ValidDate` filled, a `CompteNum` that starts with three digits, dates
`AAAAMMJJ` between 1900 and 2099, numeric amounts, never a debit and a credit
on one line, a `DateLet` beside every `EcritureLet`, every entry balanced and
on one date, nothing after the closing date — and every character in
ISO 8859-15. The check was a script run from outside this repository.

| File | Result |
|---|---|
| The golden year of the French pack (`packs/fr/golden/scenario.json`), replayed through Ekwo OS, `fec_lines()` → `generateFec()` → `encodeFec()`: 51 lines, 18 entries | no error |

The first run wrote the file in UTF-8, and one account label of the pack
carries an em dash (U+2014), which ISO 8859-15 does not have. `encodeFec()`
was added for it, with the tests that would have caught it
(`test/fec.test.ts`, *encodeFec*).

What is still open: a run of *Test Compta Demat* itself, on Windows, on that
file. It takes the file name above, the closing date, the category
(BIC, IS, BNC or BA) and the chart; its report is the evidence.

## Reading one back

`readFec()` goes the other way: the file this package writes, and the one any
package that keeps books in France hands over when asked for a year, into the
plain shape every reader of an accounting export in this repository declares
— accounts, parties, entries, violations.

```ts
import { readFec } from '@ekwo-ai/fec';

const books = readFec(bytesOrString);                            // UTF-8, fatally
const latin = readFec(bytes, { encoding: 'iso-8859-15' });       // said, never guessed

books.entries;    // [{ journal: 'VE', number: '1', date: '2025-01-15', reference: 'F-001', lines: […] }, …]
books.contacts;   // one per CompAuxNum, named by CompAuxLib
books.violations; // an entry that does not balance, a line with two sides, an entry on two dates
```

- The columns are found **by their names in the header**, which the arrêté
  makes mandatory: the variants of the text add columns (a cash-basis
  taxpayer's four) or write `Montant` and `Sens` instead of `Debit` and
  `Credit`, and all of them read.
- The separator is the one the header uses, a tab or a vertical bar. Dates are
  `AAAAMMJJ`, refused otherwise; an amount has a comma or a point as its
  decimal mark and nothing else.
- An entry is the lines that share a `JournalCode` and an `EcritureNum`. Each
  line keeps its party (`CompAuxNum`), its currency amount (`Montantdevise`,
  `Idevise`) and its reconciliation mark (`EcritureLet`).
- A FEC is kept in the currency of the books and never says which, so
  `currency` is null. The *à-nouveaux* arrive as the entries of their journal,
  like any other: saying that journal is the opening is the importer's
  business.

What does not add up comes back in `violations`, the entry as written beside
it; what is not a FEC is thrown as a `BooksFileError` with a `code`. In
[Ekwo OS](https://github.com/Ekwo-ai/ekwo-os) this is `ekwo import fec <file>`.

The separators are options: `decimalSeparator`, `fieldSeparator`, `newline`,
`header`. The defaults are what the French tooling expects.

MIT.
