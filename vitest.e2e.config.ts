import { defineConfig } from 'vitest/config';

// Browser tests, run locally (`npm run test:e2e`), not in CI: they open the real app in Chrome. Needs network (map style/tiles) and Chrome installed;
// set CHROME_PATH if it is not in the default macOS location.
export default defineConfig({
  test: {
    include: ['e2e/**/*.e2e.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 90_000,
    fileParallelism: false,
  },
});
