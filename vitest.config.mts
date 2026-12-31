import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // a separate database, because the tests delete every job
    env: { DATABASE_URL: 'postgres://postgres:postgres@localhost:5433/jobqueue_test' },
  },
});