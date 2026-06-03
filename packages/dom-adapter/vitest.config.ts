import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    include: ['__tests__/**/*.test.ts'],
    // jsdom needed for runtime tests that exercise the EcssElement /
    // EcssBlock base classes against a real DOM. Generator tests work
    // fine in either env — jsdom is a superset.
    environment: 'jsdom',
  },
});
