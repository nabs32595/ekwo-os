/**
 * The identifiers and the code lists of annex I of Orden HAC/1028/2026, as
 * the order and the documents of the AEAT publish them. Every list is cited
 * by its name in the annex; nothing here is a rule of EN 16931, which
 * `@ekwo-ai/peppol-ubl` carries.
 */

/**
 * BT-24, as annex I (BG-2) and the example file of the AEAT write it: the
 * semantic model EN 16931 in its 2026 version, extended by the public
 * solution (SPFE), version 1.0.0.
 */
export const CUSTOMIZATION_ID = 'urn:cen.eu:en16931:2026#conformant#urn:aeat.es:spfe:1.0.0:extended';

/**
 * BT-23, the business process. The order as published in the BOE writes
 * `urn:aeat:names:specification:ubl:schema:profile:B2B`; the annex the AEAT
 * publishes on its developers' portal (19 October 2026) and its example
 * invoice both write the value below, without `ubl:`. The portal is what the
 * validator of the public solution is built from, so its value is written,
 * and the README names the difference.
 */
export const PROFILE_ID = 'urn:aeat:names:specification:schema:profile:B2B';

/** The qualifier of the codes of list L10 (additional supporting documents). */
export const DOCUMENT_QUALIFIER = 'urn:aeat:names:specification:schema:';

/** The qualifier of the codes of list L8 (item properties): `REGI`, the regime key. */
export const REGIME_PROPERTY = 'urn:aeat:names:specification:schema:lin:REGI';

/** List L1: the invoice type codes (BT-3) the public solution takes. */
export const INVOICE_TYPE_CODES = ['380', '384', '388', '389', '471'] as const;

/** List L2.A: why a corrected invoice corrects (BT-ES-27), with the description annex I gives it. */
export const RECTIFICATION_TYPES: Readonly<Record<string, string>> = {
  R1: 'Factura Rectificativa (Error fundado en derecho y artículo 80 Uno Dos y Seis LIVA).',
  R2: 'Factura Rectificativa (artículo 80.3).',
  R3: 'Factura Rectificativa (artículo 80.4).',
  R4: 'Factura Rectificativa (Resto).',
};

/** List L2.B: how it corrects (BT-ES-28). A credit note of the books corrects by difference. */
export const RECTIFICATION_BY_DIFFERENCE = { code: 'I', description: 'Rectificativa por diferencias.' } as const;

/** BT-ES-24, the national tax, by the code the AEAT gives it elsewhere (`01`, `02`, `03`). */
export const NATIONAL_TAXES: Readonly<Record<string, 'IVA' | 'IPSI' | 'IGIC'>> = {
  '01': 'IVA',
  '02': 'IPSI',
  '03': 'IGIC',
};

/** Lists L3A, L3B and L3C: the regime keys (BT-161) of each national tax. */
export const REGIME_KEYS: Readonly<Record<'IVA' | 'IGIC' | 'IPSI', readonly string[]>> = {
  IVA: ['01', '02', '03', '04', '05', '06', '07', '08', '09', '11', '14', '15'],
  IGIC: ['01', '02', '03', '04', '05', '06', '07', '08', '09', '11', '14', '15', '17', '18', '19'],
  IPSI: ['01', '08', '11', '19', '20'],
};

/** List L4: the VAT categories (BT-95, BT-102, BT-118, BT-151) the public solution takes. K is not one of them. */
export const VAT_CATEGORIES: readonly string[] = ['S', 'Z', 'E', 'AE', 'O', 'G', 'L', 'M', 'N', 'D', 'F'];

/**
 * Table ES-4 of the business rules of annex I (BR-ES-IVA-CR-1 to 7): under
 * IVA, the regime keys a line of each category may carry. BR-ES-IVA-CR-8 and
 * 9 (categories D and F) are left out: their numbers contradict their own
 * names and list L3A — 03 is second-hand goods there and 05 travel agencies —
 * and a rule that can be read two ways is not re-read either way.
 */
export const IVA_KEYS_BY_CATEGORY: Readonly<Record<string, readonly [rule: string, keys: readonly string[]]>> = {
  S: ['BR-ES-IVA-CR-1', ['01', '07', '09', '11', '14', '15']],
  Z: ['BR-ES-IVA-CR-2', ['01', '07', '09']],
  E: ['BR-ES-IVA-CR-3', ['01', '04', '07', '09']],
  AE: ['BR-ES-IVA-CR-4', ['01', '04', '11']],
  O: ['BR-ES-IVA-CR-5', ['01', '08', '09']],
  G: ['BR-ES-IVA-CR-6', ['02']],
  N: ['BR-ES-IVA-CR-7', ['01', '06']],
};

/** BR-ES-S-1 and BR-ES-N-3: the rates of IVA a line of category S, or N, may carry. */
export const IVA_RATES = ['4', '10', '21'] as const;
/** BR-ES-S-2 and BR-ES-N-4: the rates a corrected invoice (384, 471) may carry besides, of the periods they applied in. */
export const IVA_RATES_OF_CORRECTIONS = ['5', '2', '7.5'] as const;

/**
 * BR-ES-N-5: the rates of the equivalence surcharge (*recargo de
 * equivalencia*) that go with each rate of IVA. 21 % takes 5.2 %, or 1.75 %
 * on tobacco.
 */
export const SURCHARGE_RATES: Readonly<Record<string, readonly string[]>> = {
  '21': ['5.2', '1.75'],
  '10': ['1.4'],
  '4': ['0.5'],
  '5': ['0.62'],
  '2': ['0.26'],
  '7.5': ['1'],
  '0': ['0'],
};

/** BR-ES-E-1: the VATEX-EU codes an exempt line under IVA may not carry. */
export const VATEX_EU_NOT_EXEMPT = ['VATEX-EU-AE', 'VATEX-EU-D', 'VATEX-EU-F', 'VATEX-EU-G', 'VATEX-EU-I', 'VATEX-EU-IC', 'VATEX-EU-J', 'VATEX-EU-O'];

/** BR-ES-O-1: the only exemption codes of an operation not subject to IVA. */
export const VATEX_NOT_SUBJECT = ['VATEX-EU-O', 'VATEX-EU-AE', 'VATEX-ES-N1', 'VATEX-ES-N2'];

/** The first day of the order in force (BR-ES-CO-1): no invoice of the public solution is older. */
export const ORDER_IN_FORCE = '2026-10-06';
