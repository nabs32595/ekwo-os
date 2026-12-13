# Connectors: what Ekwo reads, writes and connects to

Every integration of Ekwo, available or planned, one line each: the exports
`ekwo import` and the MCP tool `import_books` read, the electronic invoicing
networks, the banks and the agents. A line says one of three states:

- **available** — the reader or the brick exists in this repository and is
  tested here. Each lives in [`packages/formats/`](../packages/formats/README.md),
  or in the package the line names, and its README says what it reads or writes.
- **operated by Ekwo Cloud** — it runs only in [Ekwo Cloud](https://cloud.ekwo.ai),
  the hosted edition, because somebody has to keep a contract, a credential or
  a machine alive for it ([`cloud-services.md`](cloud-services.md)). What this
  repository holds of it, if anything, is on the line.
- **planned** — with no date. Nothing of it works today.

How an import works — the correspondence of accounts, the rehearsal, all or
nothing — is [`import.md`](import.md).

This page says what is read, written or connected, and — under
[Read and write — planned](#read-and-write--planned) — what is coming. It says
nothing else about the software, the networks or the banks named.

## Books

| Source | Command | Export expected | Official page | State |
|---|---|---|---|---|
| Any ledger | `ekwo import trial-balance` | A trial balance as CSV: account, debit, credit, or a signed balance | — | available |
| FEC (France) | `ekwo import fec` | The *fichier des écritures comptables*, arrêté du 29 juillet 2013 (art. A. 47 A-1 LPF) | Livre des procédures fiscales, art. A. 47 A-1 | available |
| Exact Online | `ekwo import exact-online` = `xaf` | The XML Audit File (XAF), version 3.2 or 4.0, exported under *Import/Export > Export > Audit file*; entries not yet processed are not in it. Its opening balance opens on the day the file gives | [Auditfiles in xml-formaat (XAF) exporteren](https://support.exactonline.com/community/s/article/All-All-HNO-Task-general-importexport-gen-impexp-auditt?language=nl_NL); the format: [XMLAuditfile Financieel (XAF) v 4.0.3](https://odb.belastingdienst.nl/auditfiles/xmlauditfile-financieel-xaf-v-4-0-3/), [v 3.2.1](https://odb.belastingdienst.nl/auditfiles/auditfile-financieel-xaf-v-3-2-1/) | available |
| Odoo (Accounting), 17 and 18 | `ekwo import odoo` = `journal-items` | Journal Items exported as CSV (labels or field names), and optionally the chart of accounts and the partners, each exported as CSV | [Export and import data — 17.0](https://www.odoo.com/documentation/17.0/applications/essentials/export_import_data.html), [18.0](https://www.odoo.com/documentation/18.0/applications/essentials/export_import_data.html) | available |
| Pennylane | `ekwo import pennylane` = `fec` | The FEC, exported under *Comptabilité > Saisie > Exports > Exporter le FEC*: the text file inside the ZIP it downloads, separated by tabs, in UTF-8. Account numbers are read as the file writes them, with the digit the export appends to some of them | [Exporter un FEC](https://help.pennylane.com/fr/articles/18662-exporter-un-fec) | available |
| QuickBooks Online | `ekwo import quickbooks-online` = `transaction-journal` | The Journal report with its Account # column, exported to Excel and saved as CSV; optionally the Account List, exported and saved the same way. Dates in digits are read in the order given by `--date-order` | [Print a journal entry report](https://quickbooks.intuit.com/learn-support/en-us/help-article/journal-entries/print-journal-entry-report/L1IhAG8PT_US_en_US), [Export reports to Excel](https://quickbooks.intuit.com/learn-support/en-us/help-article/report-management/export-reports-excel-quickbooks-online/L7iAoP97n_US_en_US), [Export your QuickBooks Online data](https://quickbooks.intuit.com/learn-support/en-us/help-article/list-management/export-reports-lists-data-quickbooks-online/L1xleDrLp_US_en_US) | available |
| Sage 50 (France) | `ekwo import sage-50` = `fec` | The FEC, exported under *Échanges > Exporter des écritures*, format FEC — for a closed year, *Traitements > Vérification comptable DGFIP > Export des écritures FEC*. A file that is not in UTF-8 is read with `--encoding iso-8859-15` | [Exporter un fichier FEC](https://fr-kb.sage.com/portal/app/portlets/results/viewsolution.jsp?solutionid=211010150055907) | available |
| Xero | `ekwo import xero` = `journal-report` | The Journal Report or the General Ledger Detail with its Journal ID and Account Code columns, exported to a spreadsheet and saved as CSV; optionally the chart of accounts and the contacts, exported as CSV | [General Ledger Detail report](https://central.xero.com/0/article/General-Ledger-Detail-report), [Journal report](https://central.xero.com/0/article/Journal-report), [Export or print your chart of accounts](https://central.xero.com/0/article/Export-or-print-your-chart-of-accounts), [Export contacts out of Xero](https://central.xero.com/0/article/Export-contacts-out-of-Xero) | available |

## Bank statements

| Source | Command | State |
|---|---|---|
| ISO 20022 camt.053 | `ekwo import camt.053` | available |
| CODA (Febelfin, version 2) | `ekwo import coda` | available |
| CFONB 120 | `ekwo import cfonb120` | available |
| CSV, described by a column profile — a bank, a payment service, a card | `ekwo import csv --bank-account <id> [--csv-profile <file.json>]` — the profile is kept on the account after the first import | available |

## Banks

The account information of a bank, read through its API rather than from a
file. A reader here makes no request: it turns what the API answers into a
statement, read the way a camt.053 is. The connection — the credentials, the
fetch every night — is what Ekwo Cloud operates.

| Connector | What it does | Brick | Official page | State |
|---|---|---|---|---|
| Ponto | The accounts a company holds at its banks and their transactions, from the Ponto account information API, imported every night | [`ponto-transactions`](../packages/formats/ponto-transactions/README.md) | [Ponto documentation](https://documentation.myponto.com/) | operated by Ekwo Cloud |
| Qonto | The bank accounts of a Qonto organisation and their transactions, read only, imported every night | [`qonto-transactions`](../packages/formats/qonto-transactions/README.md) | [Qonto API reference](https://docs.qonto.com/api-reference) | operated by Ekwo Cloud |
| Qonto SEPA Direct Debit | Collecting a customer's invoice by SEPA direct debit from a Qonto account | — | [SEPA Direct Debit](https://docs.qonto.com/api-reference/business-api/payments-transfers/sepa-direct-debit/introduction) | planned |
| Revolut Business | The accounts and transactions of a Revolut Business account | — | [Business API](https://developer.revolut.com/docs/business/business-api) | planned |
| Wise | The balances and transactions of a Wise business account | — | [Wise Platform API](https://docs.wise.com/) | planned |

## Electronic invoicing

The file of an electronic invoice or of a report, written and checked against
the published rules of its standard. The module
[`einvoicing`](../modules/einvoicing/README.md) records every sending; the
network itself — a certified access point, its contract and its certificate —
is reached through Ekwo Cloud.

| Connector | What it does | Brick | Official page | State |
|---|---|---|---|---|
| AEAT B2B invoice | Spain's B2B electronic invoice of the AEAT public solution (annex I of Orden HAC/1028/2026): writes the UBL file and names every `BR-ES-*` rule and `SPFE-*` error it breaks | [`aeat-ubl`](../packages/formats/aeat-ubl/README.md) | [Solución Pública de Facturación Electrónica](https://www.agenciatributaria.es/AEAT.desarrolladores/Desarrolladores/_menu_/Documentacion/Solucion_Publica_de_Facturacion_Electronica__SPFE_/Solucion_Publica_de_Facturacion_Electronica__SPFE_.html) | available |
| E-reporting, flux 10 | France's e-reporting: writes the flow 10 file of a period — its transactions or its payments — for the accredited platform that transmits it; sends nothing | [`fr-ereporting`](../packages/formats/fr-ereporting/README.md) | [Spécifications externes B2B](https://www.impots.gouv.fr/specifications-externes-b2b) | available |
| Factur-X | Writes the CII XML of an invoice and embeds it in a PDF/A-3; reads the XML back from a received PDF | [`factur-x`](../packages/formats/factur-x/README.md) | [Factur-X](https://fnfe-mpe.org/factur-x/) | available |
| FatturaPA | Italy's electronic invoice: writes the XML the Sistema di Interscambio clears (FPR12, FPA12) and names every check of its list the file breaks; transmission to the SdI goes through an accredited channel | [`fatturapa`](../packages/formats/fatturapa/README.md) | [Formato FatturaPA](https://www.fatturapa.gov.it/it/norme-e-regole/documentazione-fattura-elettronica/formato-fatturapa/) | available |
| Flowin | A Peppol access point: sends and receives the Peppol files Ekwo writes | — | [Flowin](https://myflowin.com/) | operated by Ekwo Cloud |
| MyInvois | Malaysia's e-Invoice: writes the document the Inland Revenue Board of Malaysia validates, in JSON or XML | [`myinvois`](../packages/formats/myinvois/README.md) | [MyInvois SDK](https://sdk.myinvois.hasil.gov.my/) | available |
| Peppol BIS Billing 3.0 | Writes the UBL invoice or credit note the Peppol network carries, checks it against the published rules, reads a received one; `ekwo peppol validate` and `ekwo peppol lookup` | [`peppol-ubl`](../packages/formats/peppol-ubl/README.md) | [Peppol BIS Billing 3.0](https://docs.peppol.eu/poacc/billing/3.0/) | available |
| Recommand | A Peppol access point: sends and receives the Peppol files Ekwo writes | — | [Recommand](https://recommand.eu/) | operated by Ekwo Cloud |
| VERI\*FACTU | Spain's invoicing system: writes the record of every invoice issued, its chained fingerprint and the URL of its QR code | [`verifactu`](../packages/formats/verifactu/README.md) | [VERI\*FACTU, technical information](https://sede.agenciatributaria.gob.es/Sede/iva/sistemas-informaticos-facturacion-verifactu/informacion-tecnica.html) | available |

## Agents

| Connector | What it does | Brick | Official page | State |
|---|---|---|---|---|
| Claude | The connector of the Claude apps: the same MCP server at `https://mcp.ekwo.ai/mcp`, added by its URL and approved in the browser: no key or password in a file | [`mcp`](../packages/mcp/README.md#hosted-at-httpsmcpekwoaimcp) | [Custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) | operated by Ekwo Cloud |
| Model Context Protocol | The MCP server of Ekwo: every tool an agent keeps the books with, as the person who signed in: `npx @ekwo-ai/mcp` or `ekwo mcp` | [`mcp`](../packages/mcp/README.md) | [Model Context Protocol](https://modelcontextprotocol.io) | available |

## What an import does not take over

For every source of [Books](#books) and [Bank statements](#bank-statements):

- **Tax.** An imported line carries an account and an amount, not the tax
  that produced it. The history feeds the ledger, the trial balance and the
  statements, and no box of a VAT return.
- **Reconciliation marks.** They are read and not re-applied: an open item is
  matched in Ekwo, with `reconcile`.
- **Accounts the chart does not have.** Each old account is mapped to an
  account of the company's chart; none is created.
- **Documents.** Invoices and bills arrive as the entries they were posted as,
  not as documents that can be sent again.

## Adding a line

A reader in `packages/formats/`, named after the file it reads, tested against
fixtures that hold no real data; a line here; and, to be found by the name of
the software, an entry in the two lists that name them —
`packages/cli/src/commands/import.ts` and
`packages/mcp/src/tools/import-books.ts` — which are, with this page and the
README of each reader written against a named export, the only files
`scripts/check-no-competitor-names.mjs` lets name another product. The text
says what is read, and nothing else.

A connector of the other tables — a bank, a network, an agent, a planned
connection — is one line in its table, in alphabetical order: its name, what it
does in one sentence, the README of its brick when this repository holds one,
the provider's own page, and its state. It says `available` only once its
brick exists and is tested here, `operated by Ekwo Cloud` when it runs only
there, and `planned`, with no date, otherwise; a line moves from one state to
the next in the commit that makes it true.
## Read and write — planned

Today Ekwo reads the software of [Books](#books) from its exports and writes
into none of it. What is coming, with no date, in Ekwo Cloud: connectors that
read that software continuously through its public API, and write back into
it — received invoices as draft bills with their attachment, the entries an
agent proposes as drafts, and the status of each obligation (sent, received,
filed, refused).

| Connector | What it does | Brick | Official page | State |
|---|---|---|---|---|
| A3 | Reads the books continuously and writes drafts back | — | [a3innuva](https://www.wolterskluwer.com/es-es/solutions/a3innuva) | planned |
| Exact Online | Reads the books continuously and writes drafts back | — | [REST API resources](https://start.exactonline.nl/docs/HlpRestAPIResources.aspx) | planned |
| Pennylane | Reads the books continuously and writes drafts back | — | [Pennylane API](https://pennylane.readme.io/) | planned |
| QuickBooks Online | Reads the books continuously and writes drafts back | — | [QuickBooks Online API](https://developer.intuit.com/app/developer/qbo/docs/get-started) | planned |
| Sage | Reads the books continuously and writes drafts back | — | [Sage developer](https://developer.sage.com/) | planned |
| Xero | Reads the books continuously and writes drafts back | — | [Xero developer](https://developer.xero.com/) | planned |

Nothing is ever posted or approved in the other software on the user's
behalf: whatever Ekwo writes there arrives as a draft. The readers of the
exports stay here, in the open, and so does everything they bring in.
