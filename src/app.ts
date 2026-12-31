import express from 'express';
import { pool } from './db';

export const app = express();
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// If API_KEY is set, creating or retrying jobs requires it
app.use((req, res, next) => {
  const apiKey = process.env.API_KEY;
  if (apiKey && req.method === 'POST' && req.get('X-API-Key') !== apiKey) {
    return res.status(401).json({ error: 'missing or wrong X-API-Key' });
  }
  next();
});

const JOB_TYPES = ['send_email'];

app.post('/jobs', async (req, res) => {
  const { type, payload = {} } = req.body ?? {};

  if (!JOB_TYPES.includes(type)) {
    return res.status(400).json({ error: `type must be one of: ${JOB_TYPES.join(', ')}` });
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return res.status(400).json({ error: 'payload must be an object' });
  }

    // stop one request from blocking a worker for longer than the 30s lease
  const { delayMs } = payload;
  if (delayMs !== undefined && !(typeof delayMs === 'number' && delayMs >= 0 && delayMs <= 20000)) {
    return res.status(400).json({ error: 'delayMs must be a number from 0 to 20000' });
  }

  const key = req.get('Idempotency-Key') ?? null;
  if (key !== null && (key.length === 0 || key.length > 200)) {
    return res.status(400).json({ error: 'Idempotency-Key must be 1-200 characters' });
  }

  const inserted = await pool.query(
    `INSERT INTO jobs (type, payload, idempotency_key) VALUES ($1, $2, $3)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id, status`,
    [type, payload, key],
  );
  // 202: accepted, but not done yet
  if (inserted.rows[0]) return res.status(202).json(inserted.rows[0]);

  // The key was used before: return the original job
  const { rows } = await pool.query(
    `SELECT id, status, (type = $2 AND payload = $3::jsonb) AS same
       FROM jobs WHERE idempotency_key = $1`,
    [key, type, payload],
  );
  if (!rows[0].same) {
    return res.status(409).json({ error: 'Idempotency-Key already used for a different job' });
  }
  res.json({ id: rows[0].id, status: rows[0].status });
});

app.get('/jobs/:id', async (req, res) => {
  const { id } = req.params;
  if (!/^\d{1,18}$/.test(id)) return res.status(400).json({ error: 'invalid id' });

  const { rows } = await pool.query(
    `SELECT id, type, status, attempts, last_error, created_at, updated_at
       FROM jobs WHERE id = $1`,
    [id],
  );
  if (!rows[0]) return res.status(404).json({ error: 'job not found' });
  res.json(rows[0]);
});

app.post('/jobs/:id/retry', async (req, res) => {
  const { id } = req.params;
  if (!/^\d{1,18}$/.test(id)) {
    return res.status(400).json({ error: 'invalid id' });
  }

  const { rows } = await pool.query(
    `UPDATE jobs
        SET status = 'pending', attempts = 0, run_at = now(), updated_at = now()
      WHERE id = $1 AND status = 'dead'
      RETURNING id, status`,
    [id],
  );
  if (!rows[0]) return res.status(409).json({ error: 'only dead jobs can be retried' });
  res.status(202).json(rows[0]);
});