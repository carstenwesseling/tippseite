// Tests der Firestore-Regeln: laufen nur gegen den Emulator (`npm run test:rules`), nicht in `npm test`.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/rules/**/*.rules.js'],
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
