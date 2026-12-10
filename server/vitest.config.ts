import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // The tests share one database, so files run one after another.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
