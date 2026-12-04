import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{shared,client,server,scripts}/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    passWithNoTests: true,
    // Lets tests read stylesheets with `?raw` (client palette and contrast checks).
    css: { include: [/\.css\?raw$/] },
  },
});
