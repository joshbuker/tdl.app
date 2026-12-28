import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'client',
    include: ['src/**/*.test.ts', 'src-electron/**/*.test.ts', 'tools/**/*.test.ts'],
  },
});
