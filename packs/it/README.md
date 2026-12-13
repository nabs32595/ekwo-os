# Italy

Everything Italy adds to Ekwo, as data: a chart of accounts built on the
statutory captions of the balance sheet and the income statement, the
journals, the VAT rates with their history and where each one posts, the
boxes of the annual VAT return, the balance sheet and income statement of
the Civil Code, and the sentences the invoicing rules put on an invoice. The
format is [`docs/packs.md`](../../docs/packs.md); this file says where the
content came from and which decisions it rests on, so that an Italian
accountant reading the pack can disagree with a specific sentence rather
than with the whole of it.

**Status: `community`.** Nobody has reviewed it against the law they apply.
The figures are replayed against a year of books by `tests/golden.test.ts`,
which proves the pack is coherent and proves nothing about whether it is
right.

## Sources

Every rate, box, mention and statement line carries its own
`legal_reference` and the key of the text it is in. The register in
`pack.json` holds the consolidated texts on Normattiva, the forms and their
instructions published by the Agenzia delle Entrate, and the standards of
electronic invoicing.

## The chart of accounts

**Italy publishes no official numbered chart of accounts.** The Codice
civile fixes the *captions* a balance sheet and an income statement must
carry — art. 2424 and art. 2425 — and says nothing about how a company
numbers the accounts that feed them. The numbering of `accounts.csv` is
therefore this pack's own convention, built to read onto those captions
cleanly, and not a text to cite: a reviewer should read the *statement
lines* against the law and the *account codes* against nothing but internal
consistency.

Language: the pack is written in Italian (`defaults.language: it`). The
English labels of `i18n/en.json` are a translation for a reader and never a
filing — see `i18n/README.md`.

## The statements

`IT-CC-BS` (stato patrimoniale) and `IT-CC-IS` (conto economico) carry the
letters and Roman numerals of art. 2424 and art. 2425 as their line codes,
and the wording is close to the article's own. Several captions the two
articles name are not reached by any account of this chart and are left out
rather than declared empty: **A) crediti verso soci** (no subscribed,
unpaid capital modelled), **B) fondi per rischi e oneri** and **C) TFR** as
a balance-sheet heading of its own — the severance provision is folded into
the payables of D, which understates the letter of art. 2424 and is flagged
below. `xbrl` is null on every line: the CNDCEC publishes a taxonomy for
XBRL filing and nobody has mapped it here.

## Taxes

A code is a rate at a date. The pack carries the four positive rates of
art. 16 D.P.R. 633/1972, each on the row the 2026 Modello IVA prestamps for
it:

| Rate | In force since | Modello IVA row |
|---|---|---|
| 22 % (ordinaria) | 1.10.2013 | VE23 / VF13 |
| 10 % (ridotta) | 1997 | VE22 / VF11 |
| 5 % (ridotta) | 1.1.2016 | VE21 |
| 4 % (minima) | 1989 | VE20 |

Beside them: exports (art. 8, box VE30 field 2), intra-Community supplies of
goods (art. 41 D.L. 331/1993, box VE30 field 3), generic services to an EU
taxable person (art. 7-ter, box VE34 — not VE30, which the form reserves
for goods), an exemption of art. 10 (healthcare, box VE33), the domestic
reverse charge of construction subcontracting and of cleaning/demolition/
installation/completion services on buildings (art. 17, comma 6, letters a)
and a-ter), boxes VE35 fields 4 and 8), the self-assessment of an intra-
Community acquisition of goods (art. 38 D.L. 331/1993, box VJ9), of a
generic service received from a supplier established in the Union or
outside it (art. 17, comma 2, box VJ3 — the Modello IVA does not separate
the two, and neither does this pack's box, though the invoice-facing
`treatment` still does), and the 20 % withholding on self-employment fees
(art. 25 D.P.R. 600/1973).

**A box identifier never carries a colon that is not the base/tax/total
qualifier the schema reserves.** Where the official form disposes several
figures of one row in separate boxes — VE30's export and intra-Community
columns, VE35's construction and cleaning columns — this pack spells them
`VE30C2`, `VE30C3`, `VE35C4`, `VE35C8`: the campo number appended to the row,
with a letter instead of a colon.

**One posting, two rows.** An intra-Community acquisition and a reverse
charge on services are declared once, with a `base` posting naming both the VJ row
(the tax due) and the VF row (the tax deducted) as a list, and two `tax`
postings, one to each side. The pack's VAT control accounts (1110
deductible, 2200 output) carry both legs, so the two amounts, being equal,
leave the cash position untouched and only the declaration shows they
happened.

**The liquidazione clears into accounts of its own.** 1110 and 2200 accrue,
invoice by invoice, the VAT a period deducts and the VAT it collects; they
are never the account a return settles into. `defaults.roles.tax_payable`
(2201, Erario c/IVA da versare) and `tax_receivable` (1111, Erario c/IVA a
credito da riportare) are separate accounts that only the liquidazione
touches, carrying what a period owes or the credit it carries forward until
the payment or the next declaration clears them.

**What is not here, and why:**

- **Split payment (scissione dei pagamenti, art. 17-ter).** A sale to a
  public administration is invoiced with VAT shown, and the administration
  pays the price to the seller and the VAT directly to the Treasury — a
  three-party shape no posting of this core expresses; see
  [`docs/international.md`](../../docs/international.md#what-an-international-core-needs-and-does-not-have).
- **The transmission to the Sistema di Interscambio.** The pack declares
  the clearance and Ekwo writes the file; sending it through an accredited
  channel is a transport's. See "E-invoicing" below.
- **The regime forfettario** (flat-rate scheme for small businesses, legge
  190/2014, art. 1, commi 54-89): a substitute income tax with no VAT
  charged on sales, a property of the taxpayer this pack's single chart does
  not model.
- **VAT groups** (art. 70-bis to 70-duodecies) and the annual pro rata for a
  company with significant exempt turnover (art. 19, comma 5, and the
  sections 3-A and 3-B of quadro VF).
- **Esterometro.** Abolished from 1 July 2022 (D.L. 73/2022): cross-border
  operations are reported through the ordinary electronic invoice and the
  self-invoicing document types (TD17, TD18, TD19), not a separate filing.

## The annual VAT return

`IT-DICH-IVA` transcribes quadri VE (sales), VF (purchases and the
deduction), VJ (self-assessed operations) and VL/VX (the settlement), as
numbered on the Modello IVA 2026 (period 2025). It does not transcribe the
agricultural flat-rate compensation rows (VE1-VE11, VF1-VF10, VF12, the
whole of sezione 3-B), the pro rata of exempt operations (sezione 3-A), VAT
groups, prior-year credits or refund requests (VL5-VL31), or the *imponibile*
column of VE24 and VF25, which no box downstream of this pack reads.

**No `deadline` is declared.** The return is due between 1 February and 30
April of the following year (D.P.R. 322/1998, art. 8, comma 1) — the last
day of the *second* month after the period, not the first, which is all the
three deadline rules of the format can express, and no approximation is
written that could land after the legal date in some years.

## Invoices

- **Numbering**: `gapless_per_year`, one series per calendar year with the
  year in the number. Since legge 228/2012, art. 1, comma 325, the law
  itself only requires a progressive, unique number (art. 21, comma 2,
  lettera b) — the yearly series is this pack's proposal, not a requirement.
- **Tax point**: `invoice_if_issued` — delivery for goods and payment for
  services (art. 6, commi 1 and 3), displaced by an earlier invoice (art. 6,
  comma 4).
- **Payment terms**: 30 days by default, up to 60 if agreed in writing and
  not gravely unfair to the creditor (D.Lgs. 231/2002, artt. 4 and 7).
- **Mentions**: *inversione contabile* for the reverse charge, and the
  non-taxable/non-subject/exempt wording for exports, intra-Community
  operations and art. 10 exemptions (art. 21, commi 6 and 6-bis).

### E-invoicing

B2B and B2C electronic invoicing through the Sistema di Interscambio (SdI)
has been mandatory since 1 January 2019 (legge 205/2017, art. 1, commi
909-910, amending D.Lgs. 127/2015, art. 1). The SdI is the state's own
**clearance** step: it gives every file its identifier, checks it, and
either delivers it to the recipient or rejects it (notifica di scarto).

Since version 0.4.0 the pack says so in the shape the core reads:

- **`einvoicing.profile` is `fatturapa`**, `mandatory_from` 2019-01-01,
  `obligation` `mandatory`. The file is written by
  [`@ekwo-ai/fatturapa`](../../packages/formats/fatturapa/): FPR12 to a
  private party, FPA12 to the office of a public administration, TD01 for
  an invoice and TD04 for a credit note, under schema 1.2.4 and the
  Specifiche tecniche operative del formato 1.5 (20 November 2026), with
  every check of the SdI's Elenco dei controlli 2.1 it can read on the file.
- **`einvoicing.fiscalisation`** is a clearance regime, format `fatturapa`:
  `verification` `none` — the invoice carries no link or QR code to the
  SdI — and one file at a time to the authority's service. A delivered
  invoice is not cancelled at the SdI but corrected by a credit note; the
  15-day acceptance or refusal a public administration may send on an FPA12
  invoice (notifica di esito committente) is not modelled.
- **`tax_attributes`** give each zero-rate sale code its Natura —
  `IT-S-EXP` N3.1, `IT-S-ICG` N3.2, `IT-S-ICS` N2.1, `IT-S-EXE` N4,
  `IT-S-RC-EDIL` N6.3, `IT-S-RC-PULIZIE` N6.7 — and every sale code
  `fatturapa_regime_fiscale` RF01, the ordinary regime, the only one this
  pack books.
- **The identifiers the SdI reads** are kept on the company and on the
  contact (`identifiers`), by scheme: `CF` the Codice Fiscale, `SDI` the
  Codice Destinatario (seven characters, or the six of a public
  administration's Codice Ufficio, which makes the file FPA12), `PEC` the
  certified e-mail address an invoice is delivered to under the Codice
  Destinatario 0000000. The partita IVA is the VAT number. `vat_scheme` is
  `0211` (AGID's Peppol Italia scheme for the partita IVA; `0210` is the
  Codice Fiscale); `party_scheme` stays null because a Codice Destinatario
  and a PEC address are not ISO 6523 identifiers.

Sources: the Specifiche tecniche operative del formato 1.5 and the schema
1.2.4 (`fatturapa-formato`), the Specifiche tecniche relative al Sistema di
Interscambio 1.8.5 and the Elenco dei controlli 2.1 (`sdi-specifiche-tecniche`),
all of 20 November 2026, consulted on 12 December 2026.

**What it does not do yet**: send the file (SDICoop, SDIFTP or PEC, each an
accreditation of the transmitter), sign it (mandatory for FPA12), read the
SdI's receipts back, or write what this pack does not book — split payment
(scissione dei pagamenti, EsigibilitaIVA `S`), withholding tax, stamp duty,
and the self-invoicing document types TD16 to TD29 for purchases.

## What a reviewer should look at first

1. **The chart of accounts is this pack's own numbering**, not a published
   plan — every account code, as opposed to every statement line, needs an
   accountant's eye rather than a citation.
2. **The exemption reason code of `IT-S-EXE`** (`VATEX-EU-D`): one of four
   codes the VATEX list pairs with category `E`, chosen as a placeholder and
   not verified against art. 10, comma 1, n. 18 specifically.
3. **`VJ3` shared by EU and non-EU services**: the Modello IVA gives the two
   one row; whether a reader expects them split anyway is worth asking a
   preparer.
4. **The severance provision (TFR, fondo trattamento di fine rapporto)**
   sits among the payables of the balance sheet rather than under its own
   letter C, which art. 2424 gives it.
5. **Numbering `gapless_per_year`**: common practice, not a requirement
   since the 2013 reform of art. 21.
6. **No deadline on the annual return**: deliberate, see above.
