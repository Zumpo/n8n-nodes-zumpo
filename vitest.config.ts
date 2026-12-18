import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'n8n-nodes-zumpo',
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
