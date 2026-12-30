import express from 'express';
import { pool } from './db';

const app = express();
app.use(express.json());

const JOB_TYPES = ['send_email'];

app.post('/jobs', async (req, res) => {
  const { type, payload = {} } = req.body ?? {};

  if (!JOB_TYPES.includes(type)) {
    return res.status(400).json({ error: `type must be one of: ${JOB_TYPES.join(', ')}` });
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return res.status(400).json({ error: 'payload must be an object' });
  }

  const { rows } = await pool.query(
    'INSERT INTO jobs (type, payload) VALUES ($1, $2) RETURNING id, status',
    [type, payload],
  );
  // 202: accepted, but not done yet
  res.status(202).json(rows[0]);
});

app.get('/jobs/:id', async (req, res) => {
  const { id } = req.params;
  if (!/^\d{1,18}$/.test(id)) {
    return res.status(400).json({ error: 'invalid id' });
  }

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

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`API listening on ${port}`));