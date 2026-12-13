# @ekwo-ai/aeat-ubl

The Spanish B2B electronic invoice of the public e-invoicing solution of the
AEAT (*solución pública de facturación electrónica*, SPFE): the semantic model
EN 16931 in UBL, as annex I of Orden HAC/1028/2026 extends it, written from a
posted document, with every published rule the file breaks named by the
identifier the AEAT gives it.

```ts
import { generateAeatUbl } from '@ekwo-ai/aeat-ubl';

const { file, filename, violations } = generateAeatUbl({ header, lines, taxes });
if (violations.length > 0) {
  // Fix the books — an address, a NIF, why a credit note corrects — and write it again.
}
```

The three rows are the columns of `document_header`, `document_line_items`
and `document_tax_summary` of [Ekwo OS](https://github.com/Ekwo-ai/ekwo-os),
declared in the types of `@ekwo-ai/peppol-ubl`: any invoicing system that can
produce them can use this package. It reads no database, computes no total,
and sends nothing.

## Built on `@ekwo-ai/peppol-ubl`

The Spanish file is EN 16931 in UBL, like a Peppol BIS Billing 3.0 file, and
everything the two share is `@ekwo-ai/peppol-ubl`'s and is not repeated here:
how the books become the model of the standard, the order of the elements of
the schema, and the rules of EN 16931 its `check()` re-reads. This package is
what annex I adds or restricts, and nothing else — which is why it is the one
brick of `packages/formats` that depends on another.

| What annex I says | What this package does |
|---|---|
| BT-24 `urn:cen.eu:en16931:2026#conformant#urn:aeat.es:spfe:1.0.0:extended`, BT-23 the B2B process | Writes both (see *What is uncertain* for BT-23) |
| The public solution takes no UBL `CreditNote` | A credit note is an `Invoice` of type **384**, corrected **by difference** (`I`, list L2.B): its quantities, net amounts, bases, taxes and totals are the books' with the sign turned, and its prices are not |
| BG-24 *tipo de factura rectificativa* (list L2.A) | `R1` to `R4`, from `header.rectification_type`; the books do not record which article a credit note is issued under, so a credit note without it is written without the group and reported (`SPFE-CORE-51`) |
| BT-32 under `LOC`, `schemeID="FC"`, and BT-30 the same NIF (BR-ES-CO-10) | A party whose VAT identifier begins with `ES`, or that is in Spain with a registration number, is named by its NIF so; any other keeps its VAT identifier (BT-31) |
| BG-32 *clave de régimen* on every line, qualified by the national tax (BT-ES-24) | `aeat_regime` and `aeat_tax` of the line, else of its tax row (by `tax_code`); absent from both, `02` for a line in category G (the only key it takes, BR-ES-IVA-CR-6) and `01` otherwise, under IGIC for category L, IPSI for M, IVA for the rest |
| BT-ES-1 *indicador de copia* | `false`, or `true` with `options.copy` for the faithful copy of article 4 |
| BG-24 *QR fiscal* | `options.fiscalQr`: the URL of the QR code of VERI\*FACTU or TicketBAI, which `@ekwo-ai/verifactu` computes |
| BT-84 with `schemeID="IBAN"`, as the example file of the AEAT writes it | Written for an account given as an IBAN |
| BT-113 only at zero (SPFE-CORE-68) | No amount paid is written: what the books say is paid — a payment received, a credit note set against its invoice — is the state of the account, not a term of the invoice; the amount due (BT-115) is the total |
| BT-119 in every group (BR-ES-15) | The rate of zero is written on a group outside the scope of VAT (O) too, which EN 16931:2017 leaves out |

## Sources

Read on 12 December 2026:

- **Orden HAC/1028/2026**, de 2 de octubre, por la que se regula la solución
  pública de facturación electrónica (BOE núm. 247, 5 October 2026,
  BOE-A-2026-20587), in force on 6 October 2026: articles 3 and 4, annex I
  (the fields of the invoice and of the faithful copy, their UBL paths and
  lists L1 to L10) and annex II. <https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-20587>
- **Real Decreto 238/2026**, de 25 de marzo, final provision four: the
  obligation applies twelve months after the order came into force for a
  company whose turnover exceeded 8 million euros the year before, and
  twenty-four months after for the others — 6 October 2027 and 6 October 2028.
- The **developers' portal of the AEAT**, section *Solución Pública de
  Facturación Electrónica (SPFE)*
  (<https://www.agenciatributaria.es/AEAT.desarrolladores/Desarrolladores/_menu_/Documentacion/Solucion_Publica_de_Facturacion_Electronica__SPFE_/Solucion_Publica_de_Facturacion_Electronica__SPFE_.html>):
  - *Anexo I — Contenido y estructura de los campos de la factura electrónica*
    (`A1-Proyecto-OM-FE.pdf`, 19 October 2026);
  - *Descripción de validaciones de factura electrónica en SPFE*, version
    0.1.1, 24 November 2026;
  - *Reglas de negocio asociadas al Anexo I de Factura electrónica*
    (`ReglasNegocio_AnexoUno.pdf`), version 0.1, 19 November 2026 — the
    `BR-ES-*` rules;
  - *Errores de negocio* (`errores_negocio.properties`) — the `SPFE-*` codes;
  - *01 — Ejemplo básico para remisión* (`factura.xml`).

The AEAT says of the documents of validation and their error codes that they
may change once the test period is over. A new version of them is a new
version of this package.

## What is checked

The rules of EN 16931 that `@ekwo-ai/peppol-ubl` re-reads (`BR-*`, `BR-CO-*`,
`BR-DEC-*`, the families of each category, `UBL-*`), without the rules of
Peppol (`PEPPOL-*`), which are not those of the public solution, and without
BR-CL-17 and BR-CL-18, the list of categories of EN 16931:2017, which list L4
replaces. Then, by the identifier of the AEAT:

| Code | Rule |
|---|---|
| BR-ES-CO-1 | The invoice is not dated before 6 October 2026 |
| SPFE-CORE-31 | An invoice in another currency than the euro accounts its VAT in euros (BT-6, BT-111), which this file does not write |
| SPFE-CORE-37 | No two lines share a number |
| SPFE-CORE-01, SPFE-CORE-03 | The seller and the buyer are identified (BT-31 or BT-32, BT-47 or BT-48) |
| BR-ES-8, BR-ES-10 | An address has its street |
| BR-ES-9, BR-ES-11 | An address in Spain has its town, postal code and province |
| BR-ES-CO-2 | The operations are not dated after the invoice, but under regime 14 or 15 |
| BR-ES-IVA-CR-19 | Under regime 14 or 15, the operations are dated after the invoice |
| BR-ES-CO-6 | The payment is not due before the operations |
| BR-ES-7, BR-ES-CO-9 | The invoice referred to has a date, not after this one's |
| SPFE-CORE-18 | A transfer or a direct debit (30, 49) names an account, and no other means does |
| SPFE-CORE-51 | A corrected invoice says why it corrects: R1 to R4 |
| SPFE-LIST-10, SPFE-LIST-09 | A category is one of list L4 (no K); a national tax is IVA, IPSI or IGIC; a regime key is on the list of its tax; under IVA, no category L or M |
| BR-ES-IVA-CR-1 to 7 | Under IVA, the regime keys each category takes (table ES-4) |
| BR-ES-S-1, BR-ES-S-2 | Category S is at 4, 10 or 21 %, and a corrected invoice also at 5, 2 or 7.5 % |
| BR-ES-3 | The lease of business premises (regime 11) is at 21 % |
| BR-ES-N-3, BR-ES-N-4 | Category N is at 0, 4, 10 or 21 %, and a corrected invoice also at 5, 2 or 7.5 % |
| BR-ES-E-5, BR-ES-AE-1, BR-ES-O-2, BR-ES-G-1 | The group of an exempt, reverse-charged, non-subject or exported operation is at 0.0 |
| BR-ES-E-1 | An exempt operation does not give a reason of another category (VATEX-EU-AE, D, F, G, I, IC, J, O) |
| BR-ES-O-1 | An operation not subject to IVA gives VATEX-EU-O, VATEX-EU-AE, VATEX-ES-N1 or VATEX-ES-N2 |
| BR-ES-IVA-CR-17 | An invoice under the equivalence surcharge has no line but in category N under regime 01 |
| BR-ES-N-2, BR-ES-N-5 | Each rate of IVA under the surcharge has a group of IVA and a group of the surcharge that goes with it (5.2 or 1.75 for 21, 1.4 for 10, 0.5 for 4, 0.62 for 5, 0.26 for 2, 1 for 7.5), on the same base |

**The equivalence surcharge** (*recargo de equivalencia*) is written as the
business rules of annex I describe it: the line in category N at the rate of
IVA, and two groups of category N in the breakdown, IVA and the surcharge, on
the same base. The rows have to carry both groups: nothing is worked out here.

## What is not checked, and why

- **EN 16931:2026.** The public solution validates against the 2026 version
  of the standard (UNE-EN 16931-1:2026, UNE-CEN/TS 16931-3-2:2026), whose
  Schematron is not published yet: the AEAT says the public one remains to be
  updated. The rules re-read are those of the 2017 version, which
  `@ekwo-ai/peppol-ubl` re-reads; what 2026 changes is not known to this
  package.
- **The syntax of UBL 2.5.** The public solution refers to UBL 2.5 and takes
  earlier versions (validations, 4.1). The file uses UBL 2.1 elements only and
  is validated against the 2.1 schemas.
- **The NIF.** Its check letter, and whether it is in the census, is the
  AEAT's to say (the business rules leave it out on purpose), and so are the
  postal code and the province of an address, which the public solution
  compares with its own tables.
- **BR-ES-IVA-CR-8 and 9** (categories D and F): their regime keys contradict
  their own names and list L3A. Read either way, one of the two readings is
  wrong, so neither is checked.
- **The regime keys under IGIC and IPSI by category**, the compatibilities of
  two keys on a line (BR-ES-IVA-CR-10 to 16), the special regimes of groups of
  entities (06), cash accounting (07), travel agencies and second-hand goods:
  a line carries one key here.
- **The VATEX-ES codes**, whose list the AEAT has not published beside the
  rules that name them.
- **The non-VAT taxes and charges** (BG-ES-2, BG-34, withholdings BG-ES-4,
  BT-ES-* of list L9), the cadastral reference (BG-32 *RCAT*), third parties
  (BG-ES-1) and the authorisation of invoicing: the books publish none of them.
- **A second total in euros** (BT-6, BT-111) for an invoice in another
  currency: reported (`SPFE-CORE-31`), not written.

## What is uncertain

- **BT-23.** The order as published in the BOE writes
  `urn:aeat:names:specification:ubl:schema:profile:B2B`. The annex the AEAT
  publishes on its portal (19 October 2026) and its example invoice write
  `urn:aeat:names:specification:schema:profile:B2B`. The second is written,
  because it is what the validator of the public solution is described from;
  `PROFILE_ID` is exported for a caller who learns otherwise.
- **Where the surcharge goes.** The list of errors speaks of a `TaxTotal` of
  the surcharge (`SPFE-CORE-45`); annex I puts its breakdown in BG-23. The
  file follows the annex.

## Licence

MIT.
