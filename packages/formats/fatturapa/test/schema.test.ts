import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateXML } from 'xmllint-wasm';
import { FATTURAPA, type FatturaPAInput } from '../src/index.js';
import { b2b, b2c, creditNote, exempt, foreign, publicAdministration, reverseCharge } from './fixtures.js';

/**
 * The published schema, and what it says of every file this package writes.
 *
 * `test/xsd/` keeps the schema of the SdI, version 1.2.4, and the W3C XML
 * Signature schema it imports, unmodified — see the README there for where
 * they came from and when. The package ships none of them.
 */

const xsd = join(dirname(fileURLToPath(import.meta.url)), 'xsd');
const SCHEMA = 'Schema_VFPR12_v1.2.4.xsd';
/** The location the schema imports the signature schema from, which the validator is handed instead of fetching it. */
const DSIG = 'http://www.w3.org/TR/2002/REC-xmldsig-core-20020212/xmldsig-core-schema.xsd';

async function validate(xml: string): Promise<{ valid: boolean; errors: string[] }> {
  const result = await validateXML({
    xml: [{ fileName: 'document.xml', contents: xml }],
    schema: [{ fileName: SCHEMA, contents: readFileSync(join(xsd, SCHEMA), 'utf8') }],
    preload: [{ fileName: DSIG, contents: readFileSync(join(xsd, 'xmldsig-core-schema.xsd'), 'utf8') }],
  });
  return { valid: result.valid, errors: result.errors.map((error) => error.message) };
}

const CASES: [string, FatturaPAInput][] = [
  ['a domestic B2B invoice', b2b()],
  ['a B2C invoice', b2c()],
  ['a credit note', creditNote()],
  ['a reverse-charge invoice', reverseCharge()],
  ['an invoice with an exempt line', exempt()],
  ['an invoice to a foreign customer', foreign()],
  ['an invoice to a public administration', publicAdministration()],
];

describe.runIf(existsSync(join(xsd, SCHEMA)))('against the FatturaPA schema the SdI publishes', () => {
  it("holds the SdI's own sample of an FPR12 invoice: the schema and the validator are the right ones", async () => {
    expect(await validate(readFileSync(join(xsd, 'IT01234567890_FPR01.xml'), 'utf8'))).toEqual({ valid: true, errors: [] });
  });

  for (const [name, input] of CASES) {
    it(`${name} is a FatturaPA file`, async () => {
      const written = FATTURAPA.write(input);
      expect(written.violations).toEqual([]);
      expect(await validate(written.content)).toEqual({ valid: true, errors: [] });
    });
  }

  it('is a validator that refuses an element out of order', async () => {
    // Without this, every test above could pass against a validator that checks nothing.
    const { content } = FATTURAPA.write(b2b());
    const swapped = content.replace(/(<Divisa>[^<]*<\/Divisa>)\s*(<Data>[^<]*<\/Data>)/, '$2$1');
    expect(swapped).not.toBe(content);
    expect((await validate(swapped)).valid).toBe(false);
  });

  it('refuses a character outside Latin-1, as the brick reports it', async () => {
    const input = b2b();
    const written = FATTURAPA.write({ ...input, header: { ...input.header, buyer_name: 'Ferramenta “Lombarda”' } });
    expect(written.violations.map((each) => each.code)).toEqual(['00200']);
    expect((await validate(written.content)).valid).toBe(false);
  });
});
