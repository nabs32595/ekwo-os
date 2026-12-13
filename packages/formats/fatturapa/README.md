# `@ekwo-ai/fatturapa`

Italy's **FatturaPA** — the XML file the Sistema di Interscambio (SdI) of the
Agenzia delle Entrate checks, then delivers to the recipient or rejects — in
TypeScript, with no dependencies. Since 1 January 2019 an invoice between
persons established in Italy is issued only this way (legge 27 dicembre 2017,
n. 205, art. 1, commi 909-910): the SdI clears every invoice.

It writes the invoice (TipoDocumento `TD01`) and the credit note (`TD04`) of a
posted sale, **FPR12** to a private party — a company or a consumer — and
**FPA12** to the office of a public administration, on one code path: the
schema is the same file for both, and the six characters of the Codice
Ufficio make a file FPA12.

```ts
import { FATTURAPA } from '@ekwo-ai/fatturapa';

const { content, filename, formato, violations } = FATTURAPA.write({
  header, lines, taxes,                        // the three views of a posted document
  seller: { fiscalCode: '12345678903' },       // Codice Fiscale; RegimeFiscale read from the taxes
  buyer: { destinationCode: 'ABC1234' },       // or { pec }, or { fiscalCode } for a consumer
  preceding: null,                             // the invoice a credit note credits
  progressive: '00001',                        // the transmitter's own counter, optional
});
// filename: 'IT12345678903_00001.xml'
```

`header`, `lines` and `taxes` are one row of `document_header`, the rows of
`document_line_items` and the rows of `document_tax_summary` in
[Ekwo OS](https://github.com/Ekwo-ai/ekwo-os) — the same three reads the
other e-invoicing bricks take — declared in this package's own types, so any
invoicing system that can produce the same rows can use it. Two columns a
tax row carries come from the country pack in Ekwo: `fatturapa_natura`, the
Natura of a tax that charges nothing, and `fatturapa_regime_fiscale`, the
supplier's RegimeFiscale.

**Writing the file is all it does.** It signs nothing: a file to a public
administration is signed (CAdES or XAdES) before it is sent, and
`requiresSignature` says so. **It transmits nothing**: the SdI is reached
only through an accredited channel — **SDICoop** (web service), **SDIFTP**,
or **PEC** — or the services of the Fatture e Corrispettivi portal, each
with its accreditation, its certificates and its receipts (ricevuta di
consegna, notifica di scarto, notifica di mancata consegna). All of it
belongs to a transport. It reads no clock and no network.

## Sources

| What | Version | Where |
|---|---|---|
| Schema of the file, FPR12 and FPA12 (`Schema_VFPR12_v1.2.4.xsd`, the same file as `Schema_VFPA12_v1.2.4.xsd`) | 1.2.4 | `fatturapa.gov.it/export/documenti/fatturapa/v1.5/` |
| Specifiche tecniche operative del formato della fattura del Sistema di Interscambio (allegato A del DM 55/2013) | 1.5, 20 November 2026 | the same folder |
| Specifiche delle regole tecniche … per la trasmissione delle fatture elettroniche tramite SdI (allegato B del DM 55/2013): § 2.2, the name of the file | 1.8.5, 20 November 2026 | `fatturapa.gov.it/export/documenti/` |
| Elenco dei controlli effettuati sul file fattura del Sistema di Interscambio | 2.1, 20 November 2026 | `fatturapa.gov.it/export/documenti/fatturapa/v1.5/` |

All four are linked from
`https://www.fatturapa.gov.it/it/norme-e-regole/documentazione-fattura-elettronica/formato-fatturapa/`
and `https://www.fatturapa.gov.it/it/norme-e-regole/DocumentazioneSDI/`,
consulted on 12 December 2026. The schema, the XML Signature schema it
imports and the SdI's own sample invoice are kept under `test/xsd/` with
their SHA-256.

## What the file holds

| Element | From |
|---|---|
| 1.1.1 IdTrasmittente | `transmitter`, or the supplier: its country and its Codice Fiscale |
| 1.1.2 ProgressivoInvio, and the file name | `progressive`, or five characters derived from the number (FNV-1a, base 36) |
| 1.1.3 FormatoTrasmissione, `versione` | FPA12 for a six-character Codice Destinatario, FPR12 otherwise |
| 1.1.4 CodiceDestinatario | `buyer.destinationCode`; `XXXXXXX` for a customer not established in Italy; `0000000` otherwise |
| 1.1.6 PECDestinatario | `buyer.pec`, with `0000000` only |
| 1.2 CedentePrestatore | `seller_vat_number`, `seller.fiscalCode`, `seller_legal_name`, the address; RegimeFiscale from `seller.regime` or the taxes |
| 1.4 CessionarioCommittente | `buyer_vat_number` (its prefix is IdPaese), `buyer.fiscalCode`, `buyer_name`, the address |
| 2.1.1 DatiGeneraliDocumento | TD01 or TD04, the currency, the date, the number, `amount_total`, the note as Causale in pieces of 200 |
| 2.1.2, 2.1.3, 2.1.6 | `order_reference`, `contract_reference`, the invoice a credit note credits |
| 2.2.1 DettaglioLinee | each line of type `product`: name and description, quantity, unit, net price, discount (SC, by percentage), total, rate, Natura (the line's own, or its tax's) |
| 2.2.2 DatiRiepilogo | each tax row: rate, Natura, base, tax charged, and the sentence of the exemption as RiferimentoNormativo where it fits its 100 Latin-1 characters |
| 2.4 DatiPagamento | on an invoice whose payment means (UNTDID 4461) has a ModalitaPagamento of the same meaning: TP02, the due date, the amount due, IBAN, BIC |

The figures are the books' figures: nothing is recomputed and nothing is
rounded. Where they do not agree the way the SdI checks, the check is named.

## What is checked

Every check of the Elenco dei controlli, version 2.1, that reads the file
alone, by the SdI's error code:

| Code | Check |
|---|---|
| 00400, 00401 | a line at 0.00 names a Natura; a line that charges VAT names none |
| 00429, 00430 | the same for a summary block |
| 00445 | the generic N2, N3 and N6 are refused since 1 January 2021 |
| 00419, 00443, 00444 | every rate and Natura of the lines has its summary block |
| 00421 | Imposta = AliquotaIVA × ImponibileImporto / 100, half up to the cent, under one cent of difference |
| 00422 | per rate, the bases summarised are the lines' totals, under one euro of difference |
| 00423 | PrezzoTotale = (PrezzoUnitario − discount) × Quantita, under one cent; and a price keyed with its tax in it, which has no net price in the books |
| 00417 | the customer has a VAT number or a Codice Fiscale |
| 00425 | the number contains a digit |
| 00476 | the supplier or the customer is identified for VAT in Italy |
| 00300, 00302, 00306, 00311 | the shape of the transmitter's identifier, of a Codice Fiscale, of a Codice Destinatario |
| 00001 | the progressive of the file name: at most five characters of [A-Za-z0-9] |
| 00200 | what the schema itself refuses: a mandatory element the books do not fill (a VAT number, a name, an address, a postal code of five digits, the RegimeFiscale), a code outside its list, an amount with more than two decimals, a text longer than its element or with a character outside Basic Latin and Latin-1 |

The tolerances are the list's own words: "se la differenza tra i valori
confrontati è inferiore a ±0,01 [±1] il controllo si ritiene superato". They
are read strictly — a difference of exactly one cent is reported — so that a
file this package passes is one the SdI passes.

The tests validate every file they write against the schema with
`xmllint-wasm`, and the SdI's own sample with it.

## What is not checked, and what is not written

- **What the SdI checks against its registries**: whether a partita IVA or
  a Codice Fiscale exists in the anagrafe tributaria (00301 to 00306 beyond
  their shape, 00320 to 00324), whether a Codice Destinatario is active
  (00312) or an office is in the IndicePA (00398, 00399), duplicates (00002,
  00404, 00409), the date against the day of reception (00403), the
  signature (00100 to 00107) and the size of the file (00003).
- **What the books do not hold**: withholding tax (DatiRitenuta, 00411,
  00415), stamp duty (DatiBollo), the professional funds (DatiCassaPrevidenziale),
  split payment (EsigibilitaIVA `S`, 00420, which a sale to most public
  administrations needs), deferred VAT, the REA registration of a company,
  the CUP and CIG codes a public administration may require, the document
  types other than TD01 and TD04 (self-invoicing TD16 to TD29, debit notes,
  advance invoices) and their checks (00471 to 00475). A credit note is
  written with positive amounts, as the books hold it.
- **The simplified invoice** (FSM10) and lots of several invoices in one file.

## Licence

MIT.
