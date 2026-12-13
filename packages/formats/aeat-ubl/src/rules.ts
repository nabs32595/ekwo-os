/**
 * The published rules, re-read against what is about to be written.
 *
 * The public solution validates a file three times (the AEAT's description of
 * its validations, version 0.1.1, 4): against the UBL schema, against the
 * rules of EN 16931, and against its own business rules. The second are
 * `@ekwo-ai/peppol-ubl`'s `check()`, which re-reads the Schematron of the
 * standard; what it says of Peppol (every `PEPPOL-` code) is not a rule of
 * the public solution and is dropped, and so are the two rules of the code
 * list of categories (BR-CL-17, BR-CL-18), which list L4 replaces: it adds N,
 * D and F, and takes K and B away.
 *
 * The third are below, each under the identifier the AEAT publishes it with —
 * `BR-ES-*` from its business rules of annex I (version 0.1, 19 November
 * 2026), `SPFE-*` from its list of business errors — so that what this
 * package reports and what the public solution would answer are the same
 * code. What is not re-read is listed in the README, by name.
 */

import { type Decimal, type Violation, check, equal, formatDecimal, isZero } from '@ekwo-ai/peppol-ubl';
import {
  IVA_KEYS_BY_CATEGORY,
  IVA_RATES,
  IVA_RATES_OF_CORRECTIONS,
  ORDER_IN_FORCE,
  RECTIFICATION_TYPES,
  REGIME_KEYS,
  SURCHARGE_RATES,
  VATEX_EU_NOT_EXEMPT,
  VATEX_NOT_SUBJECT,
  VAT_CATEGORIES,
} from './codes.js';
import type { AeatModel } from './model.js';

type Address = NonNullable<AeatModel['document']['seller']['address']>;

const rate = (value: Decimal | null): string | null => (value === null ? null : formatDecimal(value));

/** BR-ES-8 to 11: an address has its street, and in Spain its town, postal code and province. */
function addressRules(address: Address | null, who: 'seller' | 'buyer', out: Violation[]): void {
  const seller = who === 'seller';
  if (address === null || address.line1 === null) {
    out.push({ code: seller ? 'BR-ES-8' : 'BR-ES-10', message: `The postal address of the ${who} has no street (${seller ? 'BT-35' : 'BT-50'}).` });
  }
  if (address !== null && address.country === 'ES') {
    const missing = [
      address.city === null ? (seller ? 'BT-37 town' : 'BT-52 town') : null,
      address.postalCode === null ? (seller ? 'BT-38 postal code' : 'BT-53 postal code') : null,
      address.region === null ? (seller ? 'BT-39 province' : 'BT-54 province') : null,
    ].filter((each): each is string => each !== null);
    if (missing.length > 0) {
      out.push({
        code: seller ? 'BR-ES-9' : 'BR-ES-11',
        message: `The ${who} is in Spain, and its address has no ${missing.join(', ')}.`,
      });
    }
  }
}

/** Every published rule the document breaks. */
export function checkAeat(model: AeatModel): Violation[] {
  const { document } = model;
  const out: Violation[] = check(document).filter(
    (each) => !each.code.startsWith('PEPPOL-') && each.code !== 'BR-CL-17' && each.code !== 'BR-CL-18',
  );
  const corrective = model.corrective;

  // --- The document -------------------------------------------------------
  if (document.issueDate < ORDER_IN_FORCE) {
    out.push({
      code: 'BR-ES-CO-1',
      message: `The invoice is dated ${document.issueDate}, before Orden HAC/1028/2026 came into force on ${ORDER_IN_FORCE}.`,
    });
  }
  if (document.currency !== 'EUR') {
    out.push({
      code: 'SPFE-CORE-31',
      message: `The invoice is in ${document.currency}: the public solution wants the VAT accounted in euros as well (BT-6, BT-111), and this file carries no second total.`,
    });
  }
  const ids = document.lines.map((line) => line.id);
  for (const id of new Set(ids.filter((each, index) => ids.indexOf(each) !== index))) {
    out.push({ code: 'SPFE-CORE-37', message: `Two lines are numbered ${id}.`, line: id });
  }

  // --- The parties ----------------------------------------------------------
  if (model.sellerId === null && document.seller.vatId === null) {
    out.push({ code: 'SPFE-CORE-01', message: 'The seller has neither a NIF (BT-32) nor a VAT identifier (BT-31).' });
  }
  if (model.buyerId === null && document.buyer.vatId === null) {
    out.push({ code: 'SPFE-CORE-03', message: 'The buyer has neither a NIF (BT-47) nor a VAT identifier (BT-48).' });
  }
  addressRules(document.seller.address, 'seller', out);
  addressRules(document.buyer.address, 'buyer', out);

  // --- The dates ------------------------------------------------------------
  const deferred = model.lines.some((line) => line.regime === '14' || line.regime === '15');
  const taxPoint = document.taxPointDate;
  if (taxPoint !== null && taxPoint > document.issueDate && !deferred) {
    out.push({
      code: 'BR-ES-CO-2',
      message: `The operations are dated ${taxPoint}, after the invoice of ${document.issueDate}, and no line is under regime 14 or 15.`,
    });
  }
  if (deferred && (taxPoint === null || taxPoint <= document.issueDate)) {
    out.push({
      code: 'BR-ES-IVA-CR-19',
      message: 'A line under regime 14 or 15 defers its VAT, and the invoice gives no date of the operations (BT-7) after its own date.',
    });
  }
  if (taxPoint !== null && document.dueDate !== null && document.dueDate < taxPoint) {
    out.push({ code: 'BR-ES-CO-6', message: `The payment is due on ${document.dueDate}, before the operations of ${taxPoint}.` });
  }
  if (document.preceding !== null) {
    if (document.preceding.issueDate === null) {
      out.push({ code: 'BR-ES-7', message: `The invoice ${document.preceding.number} it refers to has no date (BT-26).` });
    } else if (document.preceding.issueDate > document.issueDate) {
      out.push({
        code: 'BR-ES-CO-9',
        message: `The invoice it refers to is dated ${document.preceding.issueDate}, after this one of ${document.issueDate}.`,
      });
    }
  }

  // --- Payment ------------------------------------------------------------
  if (document.payment !== null) {
    const transfer = document.payment.meansCode === '30' || document.payment.meansCode === '49';
    if (transfer && document.payment.iban === null) {
      out.push({ code: 'SPFE-CORE-18', message: `Payment means ${document.payment.meansCode} names no account to pay into (BT-84).` });
    }
    if (!transfer && document.payment.iban !== null) {
      out.push({ code: 'SPFE-CORE-18', message: `Payment means ${document.payment.meansCode} is not a transfer or a direct debit, and the public solution takes an account (BT-84) with no other.` });
    }
  }

  // --- A corrected invoice --------------------------------------------------
  if (corrective && (model.rectificationType === null || RECTIFICATION_TYPES[model.rectificationType] === undefined)) {
    out.push({
      code: 'SPFE-CORE-51',
      message:
        model.rectificationType === null
          ? 'A corrected invoice says why it corrects, R1 to R4 (BT-ES-27, list L2.A), and the books do not record which article it is issued under: the row carries rectification_type.'
          : `${model.rectificationType} is not a type of corrected invoice: R1, R2, R3 or R4 (list L2.A).`,
    });
  }

  // --- Lines ------------------------------------------------------------------
  const ratesOfS: readonly string[] = corrective ? [...IVA_RATES, ...IVA_RATES_OF_CORRECTIONS] : IVA_RATES;
  for (const [index, line] of document.lines.entries()) {
    const facts = model.lines[index];
    if (facts === undefined) continue;
    const on = { line: line.id };
    const category = line.category;
    if (category !== null && !VAT_CATEGORIES.includes(category)) {
      out.push({ code: 'SPFE-LIST-10', message: `${category} is not a VAT category of list L4.`, ...on });
      continue;
    }
    if (facts.unknownTax !== null) {
      out.push({ code: 'SPFE-LIST-10', message: `${facts.unknownTax} is not a national tax: 01 IVA, 02 IPSI or 03 IGIC.`, ...on });
      continue;
    }
    const tax = facts.nationalTax as keyof typeof REGIME_KEYS;
    if (!REGIME_KEYS[tax].includes(facts.regime)) {
      out.push({ code: 'SPFE-LIST-10', message: `${facts.regime} is not a regime key of ${tax} (list ${tax === 'IVA' ? 'L3A' : tax === 'IGIC' ? 'L3B' : 'L3C'}).`, ...on });
      continue;
    }
    if (tax !== 'IVA' || category === null) continue;
    // 2.3.1 of the business rules: under IVA, neither category L nor M.
    if (category === 'L' || category === 'M') {
      out.push({ code: 'SPFE-LIST-10', message: `A line under IVA is not in category ${category}, which is the ${category === 'L' ? 'IGIC' : 'IPSI'}'s.`, ...on });
      continue;
    }
    const keys = IVA_KEYS_BY_CATEGORY[category];
    if (keys !== undefined && !keys[1].includes(facts.regime)) {
      out.push({ code: keys[0], message: `A line in category ${category} under IVA takes regime ${keys[1].join(', ')}, and this one is under ${facts.regime}.`, ...on });
    }
    const written = rate(line.rate);
    if (category === 'S' && written !== null && !ratesOfS.includes(written)) {
      out.push({
        code: corrective ? 'BR-ES-S-2' : 'BR-ES-S-1',
        message: `${written} % is not a rate of IVA of category S: ${ratesOfS.join(', ')}.`,
        ...on,
      });
    }
    if (category === 'S' && facts.regime === '11' && written !== '21') {
      out.push({ code: 'BR-ES-3', message: 'The lease of business premises (regime 11) is charged at 21 %.', ...on });
    }
    if (category === 'N' && written !== null && ![...ratesOfS, '0'].includes(written)) {
      out.push({ code: corrective ? 'BR-ES-N-4' : 'BR-ES-N-3', message: `${written} % is not a rate of IVA of category N.`, ...on });
    }
  }

  // --- The equivalence surcharge (category N, regime 01) ----------------------
  surchargeRules(model, out);

  // --- The VAT breakdown ------------------------------------------------------
  for (const subtotal of document.subtotals) {
    const category = subtotal.category;
    if (category === null) continue;
    if (!VAT_CATEGORIES.includes(category)) {
      out.push({ code: 'SPFE-LIST-09', message: `${category} is not a VAT category of list L4.` });
      continue;
    }
    const zero: Readonly<Record<string, string>> = { E: 'BR-ES-E-5', AE: 'BR-ES-AE-1', O: 'BR-ES-O-2', G: 'BR-ES-G-1' };
    const rule = zero[category];
    if (rule !== undefined && (subtotal.rate === null || !isZero(subtotal.rate))) {
      out.push({ code: rule, message: `The VAT group ${category} states a rate of ${rate(subtotal.rate) ?? 'nothing'}, and its rate is 0.0.` });
    }
    const code = subtotal.reasonCode?.toUpperCase() ?? null;
    if (category === 'E' && code !== null && VATEX_EU_NOT_EXEMPT.includes(code)) {
      out.push({ code: 'BR-ES-E-1', message: `${code} is not a reason an operation is exempt from IVA.` });
    }
    if (category === 'O' && code !== null && !VATEX_NOT_SUBJECT.includes(code)) {
      out.push({ code: 'BR-ES-O-1', message: `${code} is not a reason an operation is not subject to IVA: ${VATEX_NOT_SUBJECT.join(', ')}.` });
    }
  }

  return out;
}

/**
 * BR-ES-IVA-CR-17, BR-ES-N-2 and BR-ES-N-5. A line in category N under the
 * general regime key is under the equivalence surcharge: the invoice has
 * nothing else, and each rate of IVA of its lines has two groups of category
 * N on the same base, the rate of IVA and the rate of the surcharge that goes
 * with it.
 */
function surchargeRules(model: AeatModel, out: Violation[]): void {
  const { document } = model;
  const surcharged = document.lines.filter((line, index) => line.category === 'N' && model.lines[index]?.regime === '01');
  if (surcharged.length === 0) return;
  const others = document.lines.filter((line, index) => line.category !== 'N' || model.lines[index]?.regime !== '01');
  for (const line of others) {
    out.push({
      code: 'BR-ES-IVA-CR-17',
      message: 'An invoice under the equivalence surcharge has no line but in category N under regime 01.',
      line: line.id,
    });
  }
  const groups = document.subtotals.filter((each) => each.category === 'N');
  for (const vatRate of new Set(surcharged.map((line) => rate(line.rate) ?? ''))) {
    const vat = groups.find((each) => rate(each.rate) === vatRate);
    const allowed = SURCHARGE_RATES[vatRate] ?? [];
    const surcharge = groups.find((each) => each !== vat && allowed.includes(rate(each.rate) ?? ''));
    if (vat === undefined || surcharge === undefined) {
      out.push({
        code: 'BR-ES-N-2',
        message: `Lines at ${vatRate || 'no'} % are under the equivalence surcharge, and the breakdown lacks ${vat === undefined ? `the group of IVA at ${vatRate} %` : `the group of the surcharge at ${allowed.join(' or ')} %`}.`,
      });
      continue;
    }
    if (!equal(vat.base, surcharge.base)) {
      out.push({
        code: 'BR-ES-N-5',
        message: `The group of IVA at ${vatRate} % has a base of ${formatDecimal(vat.base, 2)} and the group of its surcharge at ${rate(surcharge.rate)} % one of ${formatDecimal(surcharge.base, 2)}.`,
      });
    }
  }
}
