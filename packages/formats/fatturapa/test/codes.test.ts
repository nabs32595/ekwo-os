import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DOCUMENT_TYPES, MODALITA_PAGAMENTO, NATURA, PAYMENT_MEANS, REGIME_FISCALE, TIPO_DOCUMENTO } from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(join(here, 'xsd', 'Schema_VFPR12_v1.2.4.xsd'), 'utf8');

/** The values of one enumeration of the schema, in its order. */
function enumeration(type: string): string[] {
  const block = new RegExp(`<xs:simpleType name="${type}">([\\s\\S]*?)</xs:simpleType>`).exec(schema)?.[1] ?? '';
  return [...block.matchAll(/<xs:enumeration value="([^"]+)"/g)].map((m) => m[1] as string);
}

describe('the code lists are the schema’s', () => {
  it.each([
    ['TipoDocumentoType', TIPO_DOCUMENTO],
    ['NaturaType', NATURA],
    ['RegimeFiscaleType', REGIME_FISCALE],
    ['ModalitaPagamentoType', MODALITA_PAGAMENTO],
  ])('%s', (type, list) => {
    expect(Object.keys(list)).toEqual(enumeration(type));
  });

  it('every document type and payment mode this package writes is in its list', () => {
    for (const code of Object.values(DOCUMENT_TYPES)) expect(TIPO_DOCUMENTO[code]).toBeDefined();
    for (const code of Object.values(PAYMENT_MEANS)) expect(MODALITA_PAGAMENTO[code]).toBeDefined();
  });
});

const peppol = join(here, '..', '..', 'peppol-ubl');

describe.runIf(existsSync(join(peppol, 'src', 'decimal.ts')))('the file this brick shares with the Peppol brick', () => {
  it('decimal.ts is the same, byte for byte', () => {
    // A brick depends on no other, so it holds a copy, and this keeps the copy honest.
    expect(readFileSync(join(here, '..', 'src', 'decimal.ts'), 'utf8')).toBe(readFileSync(join(peppol, 'src', 'decimal.ts'), 'utf8'));
  });
});
