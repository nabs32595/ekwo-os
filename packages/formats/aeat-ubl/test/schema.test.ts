import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateXML } from 'xmllint-wasm';
import { generateAeatUbl } from '../src/index.js';
import { CASES, creditNote, invoice } from './cases.js';

/**
 * The UBL schema OASIS publishes, and what it says of the files this package
 * writes. The public solution refers to UBL 2.5 and takes earlier versions of
 * an `Invoice` that carries the content of annex I (the AEAT's description of
 * its validations, 4.1); every element written here is in UBL 2.1, so the
 * files are validated against the 2.1 schemas `@ekwo-ai/peppol-ubl` keeps for
 * its own tests, unmodified, rather than a second copy of them.
 */

const here = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'peppol-ubl', 'test', 'xsd');
const common = readdirSync(join(here, 'common'))
  .filter((name) => name.endsWith('.xsd'))
  .map((name) => ({ fileName: `common/${name}`, contents: readFileSync(join(here, 'common', name), 'utf8') }));

async function validate(xml: string): Promise<{ valid: boolean; errors: string[] }> {
  const main = 'UBL-Invoice-2.1.xsd';
  const result = await validateXML({
    xml: [{ fileName: 'document.xml', contents: xml }],
    schema: [{ fileName: `maindoc/${main}`, contents: readFileSync(join(here, 'maindoc', main), 'utf8') }],
    preload: common,
  });
  return { valid: result.valid, errors: result.errors.map((error) => error.message) };
}

describe('against the UBL 2.1 schema OASIS publishes', () => {
  for (const each of CASES) {
    it(`${each.name} is a UBL invoice`, async () => {
      expect(await validate(generateAeatUbl(each.input, each.options).file)).toEqual({ valid: true, errors: [] });
    });
  }

  it('with every optional part annex I adds: a copy, a fiscal QR code, the correction of an invoice', async () => {
    const fiscalQr = {
      url: 'https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=B00000000&numserie=R-2027-0001&fecha=20-11-2027&importe=-121.00',
      system: 'VERIFACTU' as const,
    };
    const { file } = generateAeatUbl(creditNote.input, { ...creditNote.options, copy: true, fiscalQr });
    expect(await validate(file)).toEqual({ valid: true, errors: [] });
  });

  it('is a validator that refuses an element out of order', async () => {
    const { file } = generateAeatUbl(invoice.input);
    const swapped = file.replace(/(<cbc:ID>A-2027-0001<\/cbc:ID>)\s*(<cbc:CopyIndicator>false<\/cbc:CopyIndicator>)/, '$2$1');
    expect(swapped).not.toBe(file);
    expect((await validate(swapped)).valid).toBe(false);
  });
});
