import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // `packages/mcp` depends on `@ekwo-ai/core` the way a published package
      // does. In this repository the tests read its source instead of its
      // build, so `npm test` never depends on `npm run build` having run —
      // which is the order the CI uses, and the order a fresh clone has.
      '@ekwo-ai/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
      // Same reason for each format brick a test reads. A test that imports a
      // brick imports it by its published name, so what it exercises is what a
      // stranger installs, and not a relative path into a folder.
      '@ekwo-ai/fec': fileURLToPath(
        new URL('./packages/formats/fec/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/xbrl-cbso': fileURLToPath(
        new URL('./packages/formats/xbrl-cbso/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/intra-consignment': fileURLToPath(
        new URL('./packages/formats/intra-consignment/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/des': fileURLToPath(new URL('./packages/formats/des/src/index.ts', import.meta.url)),
      '@ekwo-ai/ecdf': fileURLToPath(
        new URL('./packages/formats/ecdf/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/vd': fileURLToPath(new URL('./packages/formats/vd/src/index.ts', import.meta.url)),
      '@ekwo-ai/vat-consignment': fileURLToPath(
        new URL('./packages/formats/vat-consignment/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/peppol-ubl': fileURLToPath(
        new URL('./packages/formats/peppol-ubl/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/verifactu': fileURLToPath(
        new URL('./packages/formats/verifactu/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/aeat-ubl': fileURLToPath(
        new URL('./packages/formats/aeat-ubl/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/fr-ereporting': fileURLToPath(
        new URL('./packages/formats/fr-ereporting/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/myinvois': fileURLToPath(
        new URL('./packages/formats/myinvois/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/fatturapa': fileURLToPath(
        new URL('./packages/formats/fatturapa/src/index.ts', import.meta.url),
      ),
      // Before the package itself: an alias matches a prefix, and the first that matches wins.
      '@ekwo-ai/factur-x/pdf': fileURLToPath(
        new URL('./packages/formats/factur-x/src/pdf.ts', import.meta.url),
      ),
      '@ekwo-ai/factur-x': fileURLToPath(
        new URL('./packages/formats/factur-x/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/camt053': fileURLToPath(
        new URL('./packages/formats/camt053/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/coda': fileURLToPath(new URL('./packages/formats/coda/src/index.ts', import.meta.url)),
      '@ekwo-ai/cfonb120': fileURLToPath(
        new URL('./packages/formats/cfonb120/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/csv-statement': fileURLToPath(
        new URL('./packages/formats/csv-statement/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/ponto-transactions': fileURLToPath(
        new URL('./packages/formats/ponto-transactions/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/qonto-transactions': fileURLToPath(
        new URL('./packages/formats/qonto-transactions/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/trial-balance': fileURLToPath(
        new URL('./packages/formats/trial-balance/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/journal-items': fileURLToPath(
        new URL('./packages/formats/journal-items/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/journal-report': fileURLToPath(
        new URL('./packages/formats/journal-report/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/transaction-journal': fileURLToPath(
        new URL('./packages/formats/transaction-journal/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/xaf': fileURLToPath(new URL('./packages/formats/xaf/src/index.ts', import.meta.url)),
      '@ekwo-ai/invoice-pdf': fileURLToPath(
        new URL('./packages/formats/invoice-pdf/src/index.ts', import.meta.url),
      ),
      '@ekwo-ai/document-reading': fileURLToPath(
        new URL('./packages/document-reading/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    // The core's tests, the tests each format brick brought with it, the
    // reader that composes them (`document-reading`), and the tests of each
    // module. A brick and a module are published on their own,
    // so their suites stay where they live; one `npm test` has to run all
    // three, or one of them breaks where nobody looks.
    include: [
      'tests/**/*.test.ts',
      'packages/formats/*/test/**/*.test.ts',
      'packages/document-reading/test/**/*.test.ts',
      'modules/*/tests/**/*.test.ts',
    ],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Most files start one or more PGlite, each a Postgres in WebAssembly
    // whose heap is hundreds of megabytes and is not given back to the system
    // while the process lives. Each file therefore runs in a child process of
    // its own (`forks`, isolated), which exits with the file: whatever one
    // file grew, the next does not inherit. Threads would share one process,
    // and so one heap, across every file a worker runs.
    pool: 'forks',
    isolate: true,
    // The schema is built once per run (`freshDatabase` loads it), and a file
    // that leaves a database open fails instead of holding it.
    globalSetup: ['tests/global-setup.ts'],
    setupFiles: ['tests/setup.ts'],
  },
});
