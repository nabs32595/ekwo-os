# The schemas and the sample the SdI publishes

Kept unmodified, for `test/schema.test.ts` and `test/codes.test.ts`; the
package ships none of them. Downloaded on 12 December 2026.

| File | From | SHA-256 |
|---|---|---|
| `Schema_VFPR12_v1.2.4.xsd` | `https://www.fatturapa.gov.it/export/documenti/fatturapa/v1.5/Schema_VFPR12_v1.2.4.xsd` — the schema of the ordinary invoice, version 1.2.4, published with the Specifiche tecniche operative del formato, version 1.5 of 20 November 2026. The file published as `Schema_VFPA12_v1.2.4.xsd` beside it is the same file, byte for byte: one schema covers FPR12 and FPA12. | `0b238434b0ad24c4cfc543afd6d1adcabc5978cdeab0b4235b0bc72f748e7b31` |
| `xmldsig-core-schema.xsd` | `https://www.w3.org/TR/2002/REC-xmldsig-core-20020212/xmldsig-core-schema.xsd` — the W3C XML Signature schema the FatturaPA schema imports, from the location it names. | `35cf8197da812c85e40d57891b35c94187569ed474a2dac813ce5090dafcd35c` |
| `IT01234567890_FPR01.xml` | `https://www.fatturapa.gov.it/export/documenti/fatturapa/v1.2/IT01234567890_FPR01.xml` — the SdI's own example of an FPR12 invoice, linked from the page of the format. Its names and numbers are the SdI's placeholders. | `73e61f2f71ca83937fdc2b64dfa71e45f025087b44ad73d835d8c080dc70b286` |

The format page is
`https://www.fatturapa.gov.it/it/norme-e-regole/documentazione-fattura-elettronica/formato-fatturapa/`.
