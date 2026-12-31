import { Pool } from 'pg';

export const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ??
    'postgres://postgres:postgres@localhost:5433/jobqueue',
});

// Hosted databases drop idle connections; without this handler the process would crash
pool.on('error', (err) => console.error('idle database connection error:', err.message));