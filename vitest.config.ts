import { defineConfig } from 'vitest/config';

/**
 * Vitest/Vite prebundles dependencies; this CJS package must be inlined so
 * imports resolve like Node (same as the previous file: link behavior).
 */
export default defineConfig({
  test: {
    server: {
      deps: {
        inline: ['@tantawowa/hosanna-supported-apis'],
      },
    },
  },
});
