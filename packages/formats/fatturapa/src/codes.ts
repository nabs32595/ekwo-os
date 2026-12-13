/**
 * The code lists of the FatturaPA schema this package writes, as the XSD
 * publishes them: `Schema_VFPR12_v1.2.4.xsd`, the schema of the ordinary
 * invoice to private parties and public administrations, version 1.2.4, from
 * `https://www.fatturapa.gov.it/export/documenti/fatturapa/v1.5/`. The
 * descriptions are the schema's own `xs:documentation`, in Italian.
 *
 * `test/codes.test.ts` reads the schema kept under `test/xsd/` and compares
 * every list with it, so a list here is never a list somebody remembered.
 */

/** 2.1.1.1 <TipoDocumento>: the kind of document. */
export const TIPO_DOCUMENTO: Readonly<Record<string, string>> = {
  'TD01': 'Fattura',
  'TD02': 'Acconto / anticipo su fattura',
  'TD03': 'Acconto / anticipo su parcella',
  'TD04': 'Nota di credito',
  'TD05': 'Nota di debito',
  'TD06': 'Parcella',
  'TD16': 'Integrazione fattura reverse charge interno',
  'TD17': 'Integrazione/autofattura per acquisto servizi dall\'estero',
  'TD18': 'Integrazione per acquisto di beni intraunionali',
  'TD19': 'Integrazione/autofattura per acquisto di beni da soggetti non residenti (art. 64, comma 2, e art. 72, comma 5, del D.Lgs. 10/2026)',
  'TD20': 'Autofattura per regolarizzazione e integrazione delle fatture (ex art. 6 c.9-bis d.lgs. 471/97 o art. 97, comma 5, del D.Lgs. 10/2026)',
  'TD21': 'Autofattura per splafonamento (artt. 45-47 del D.Lgs. 10/2026; eventuale variazione ai sensi dell\'art. 92 del D.Lgs. 10/2026)',
  'TD22': 'Estrazione beni da Deposito IVA',
  'TD23': 'Estrazione beni da Deposito IVA con versamento dell\'IVA',
  'TD24': 'Fattura differita di cui all\'art. 72, comma 4, lett. a), del D.Lgs. 10/2026',
  'TD25': 'Fattura differita di cui all\'art. 72, comma 4, lett. b), del D.Lgs. 10/2026',
  'TD26': 'Cessione di beni ammortizzabili e passaggi interni (art. 63 del D.Lgs. 10/2026)',
  'TD27': 'Fattura per autoconsumo o per cessioni gratuite senza rivalsa',
  'TD28': 'Acquisti da San Marino con IVA (art. 50 del D.Lgs. 10/2026; restano ferme le modalità attuative specifiche)',
  'TD29': 'Comunicazione per omessa o irregolare fatturazione (art. 72 del D.Lgs. 10/2026)',
};

/** 2.2.1.14 and 2.2.2.2 <Natura>: why a line or a group charges no VAT. */
export const NATURA: Readonly<Record<string, string>> = {
  'N1': 'Escluse ex art. 29 del D.Lgs. 10/2026',
  'N2': 'Non soggette',
  'N2.1': 'Non soggette ad IVA ai sensi dell’art. 2, comma1, art.15, artt. 17-20, art.22 D.Lgs. 10/2026',
  'N2.2': 'Non soggette - altri casi',
  'N3': 'Non imponibili',
  'N3.1': 'Non Imponibili - esportazioni',
  'N3.2': 'Non imponibili - cessioni intraunionali',
  'N3.3': 'Non imponibili - cessioni verso San Marino (art. 50 del D.Lgs. 10/2026)',
  'N3.4': 'Non Imponibili - operazioni assimilate alle cessioni all\'esportazione',
  'N3.5': 'Non imponibili - a seguito di dichiarazioni d\'intento (artt. 45, comma 1, lett. d), 46 e 47 del D.Lgs. 10/2026)',
  'N3.6': 'Non imponibili - altre operazioni che non concorrono alla formazione del plafond (artt. 48, 49, 50 e 52 del D.Lgs. 10/2026, secondo il caso)',
  'N4': 'Esenti',
  'N5': 'Regime del margine/IVA non esposta in fattura (artt. 143-148 del D.Lgs. 10/2026)',
  'N6': 'Inversione contabile (per le operazioni in reverse charge ovvero nei casi di autofatturazione per acquisti extra UE di servizi ovvero per importazioni di beni nei soli casi previsti)',
  'N6.1': 'Inversione contabile - cessione di rottami e altri materiali di recupero',
  'N6.2': 'Inversione contabile - cessione di oro e argento nonché di oreficeria usata (art. 64, comma 5, del D.Lgs. 10/2026; per l\'argento, v. anche art. 67, comma 7)',
  'N6.3': 'Inversione contabile - subappalto nel settore edile',
  'N6.4': 'Inversione contabile - cessione di fabbricati',
  'N6.5': 'Inversione contabile - cessione di telefoni cellulari',
  'N6.6': 'Inversione contabile - cessione di prodotti elettronici',
  'N6.7': 'Inversione contabile - prestazioni comparto edile e settori connessi',
  'N6.8': 'Inversione contabile - operazioni settore energetico',
  'N6.9': 'Inversione contabile - altri casi',
  'N7': 'IVA assolta in altro Stato UE e regimi OSS/IOSS (prestazione di servizi di telecomunicazioni, tele-radiodiffusione ed elettronici art. 23 e artt. 149-151 del D.Lgs. 10/2026)',
};

/** 1.2.1.8 <RegimeFiscale>: the supplier's tax regime. */
export const REGIME_FISCALE: Readonly<Record<string, string>> = {
  'RF01': 'Regime ordinario',
  'RF02': 'Regime dei contribuenti minimi (art. 1,c.96-117, L. 244/2007)',
  'RF04': 'Produttori agricoli; attività agricole connesse (Artt. 133 e 135 del D.Lgs. 10/2026)',
  'RF05': 'Vendita tabacchi (art. 139, comma 1, lett. a), del D.Lgs. 10/2026)',
  'RF06': 'Commercio fiammiferi',
  'RF07': 'Editoria (Art. 139, comma 1, lett. b), del D.Lgs. 10/2026)',
  'RF08': 'Telefonia/telecomunicazioni (Art. 139, comma 1, lett. c), del D.Lgs. 10/2026)',
  'RF09': 'Rivendita documenti di viaggio e sosta (Art. 139, comma 1, lett. d), del D.Lgs. 10/2026)',
  'RF10': 'Intrattenimenti, giochi e altre attività (Art. 139, comma 6, del D.Lgs. 10/2026)',
  'RF11': 'Agenzie di viaggio e turismo (Art. 141 del D.Lgs. 10/2026)',
  'RF12': 'Agriturismo (art. 5, c.2, L. 413/1991)',
  'RF13': 'Vendite a domicilio (art. 39, c. 6 D.Lgs. 33/2025)',
  'RF14': 'Rivendita beni usati, arte e antiquariato (Artt. 143, 147 del D.Lgs. 10/2026)',
  'RF15': 'Agenzie di vendite all\'asta beni usati (Art. 148 del D.Lgs. 10/2026)',
  'RF16': 'IVA per cassa P.A. (Art. 24, comma 5, del D.Lgs. 10/2026)',
  'RF17': 'IVA per cassa (Art. 132 del D.Lgs. 10/2026)',
  'RF18': 'Altro',
  'RF19': 'Regime forfetario (Artt. 232-243, D.Lgs. 117/2026)',
  'RF20': 'Regime transfrontaliero di Franchigia IVA (Direttiva UE 2020/285)',
  'RF21': 'Regime forfetario di cui all’art. 86 del Decreto Legislativo n. 117 del 3 luglio 2017',
};

/** 2.4.2.2 <ModalitaPagamento>: how the invoice is paid. */
export const MODALITA_PAGAMENTO: Readonly<Record<string, string>> = {
  'MP01': 'contanti',
  'MP02': 'assegno',
  'MP03': 'assegno circolare',
  'MP04': 'contanti presso Tesoreria',
  'MP05': 'bonifico',
  'MP06': 'vaglia cambiario',
  'MP07': 'bollettino bancario',
  'MP08': 'carta di pagamento',
  'MP09': 'RID',
  'MP10': 'RID utenze',
  'MP11': 'RID veloce',
  'MP12': 'RIBA',
  'MP13': 'MAV',
  'MP14': 'quietanza erario',
  'MP15': 'giroconto su conti di contabilità speciale',
  'MP16': 'domiciliazione bancaria',
  'MP17': 'domiciliazione postale',
  'MP18': 'bollettino di c/c postale',
  'MP19': 'SEPA Direct Debit',
  'MP20': 'SEPA Direct Debit CORE',
  'MP21': 'SEPA Direct Debit B2B',
  'MP22': 'Trattenuta su somme già riscosse',
  'MP23': 'PagoPA',
};

/**
 * The generic Natura codes the SdI refuses on an invoice issued from
 * 1 January 2021: a subdivision says which case it is (check 00445 of the
 * Elenco dei controlli, version 2.1).
 */
export const GENERIC_NATURA: readonly string[] = ['N2', 'N3', 'N6'];

/**
 * The document types this package writes, by the `doc_type` of the books:
 * TD01, an invoice, and TD04, a credit note (2.1.1.1 <TipoDocumento>).
 */
export const DOCUMENT_TYPES: Readonly<Record<string, string>> = {
  sale_invoice: 'TD01',
  sale_credit_note: 'TD04',
};

/**
 * A payment means of UNTDID 4461, the list the books keep, by the
 * <ModalitaPagamento> that says the same thing. A means with no counterpart
 * here is not written: DatiPagamento is optional, and a guess is worse than
 * nothing.
 */
export const PAYMENT_MEANS: Readonly<Record<string, string>> = {
  '10': 'MP01', // In cash — contanti
  '20': 'MP02', // Cheque — assegno
  '30': 'MP05', // Credit transfer — bonifico
  '42': 'MP05', // Payment to bank account — bonifico
  '58': 'MP05', // SEPA credit transfer — bonifico
  '48': 'MP08', // Bank card — carta di pagamento
  '54': 'MP08', // Credit card — carta di pagamento
  '55': 'MP08', // Debit card — carta di pagamento
  '59': 'MP19', // SEPA direct debit — SEPA Direct Debit
};

/** The Codice Destinatario of an Italian recipient reached through its PEC, or by no known channel. */
export const NO_CHANNEL = '0000000';
/** The Codice Destinatario of a recipient not resident, established or identified in Italy. */
export const FOREIGN_RECIPIENT = 'XXXXXXX';
