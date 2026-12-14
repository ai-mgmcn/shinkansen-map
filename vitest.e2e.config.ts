import { defineConfig } from 'vitest/config';

// Browser tests (`npm run test:e2e`, also a CI job after the unit tests): they open the real app in Chrome.
// Set CHROME_PATH if Chrome is not in the default macOS location.
export default defineConfig({
  test: {
    include: ['e2e/**/*.e2e.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 90_000,
    // Serial on purpose: the map is drawn with software WebGL (CPU-bound). Tried 3 at a time: slower (393 s vs 258 s) and
    // the timing-sensitive tests (camera moves, the leak check) failed, so the tests run one after another.
    fileParallelism: false,
    // one line per test as soon as it finishes (the default prints a file only once all its tests are done)
    reporters: ['verbose'],
  },
});
