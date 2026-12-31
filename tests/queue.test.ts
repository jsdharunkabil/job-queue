import { readFileSync } from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { app } from '../src/app';
import { pool } from '../src/db';
import { claimJob, processNext } from '../src/queue';

beforeAll(async () => {
  await pool.query(readFileSync('schema.sql', 'utf8'));
});

beforeEach(async () => {
  await pool.query('TRUNCATE jobs');
});

afterAll(async () => {
  await pool.end();
});

const email = { type: 'send_email', payload: { to: 'a@example.com', delayMs: 0 } };

async function addJob(payload: object = email.payload) {
  const res = await request(app).post('/jobs').send({ type: 'send_email', payload });
  return res.body.id as string;
}

async function getJob(id: string) {
  return (await request(app).get(`/jobs/${id}`)).body;
}

test('rejects an unknown job type', async () => {
  const res = await request(app).post('/jobs').send({ type: 'nope' });
  expect(res.status).toBe(400);
});

test('processes a job', async () => {
  const id = await addJob();
  await processNext();
  expect(await getJob(id)).toMatchObject({ status: 'completed', attempts: 1 });
});

test('creates one job for 10 parallel requests with the same key', async () => {
  const responses = await Promise.all(
    Array.from({ length: 10 }, () =>
      request(app).post('/jobs').set('Idempotency-Key', 'order-1').send(email),
    ),
  );
  expect(new Set(responses.map((r) => r.body.id)).size).toBe(1);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM jobs');
  expect(rows[0].n).toBe(1);
});

test('never gives the same job to two workers', async () => {
  for (let i = 0; i < 20; i++) await addJob();
  const claimed = await Promise.all(Array.from({ length: 30 }, () => claimJob()));
  const ids = claimed.flatMap((job) => (job ? [job.id] : []));
  expect(ids).toHaveLength(20);
  expect(new Set(ids).size).toBe(20);
});

test('retries a failed job, then marks it dead', async () => {
  const id = await addJob({});
  await processNext();
  expect(await getJob(id)).toMatchObject({ status: 'pending', attempts: 1 });

  // skip the backoff waits
  for (let i = 0; i < 4; i++) {
    await pool.query('UPDATE jobs SET run_at = now()');
    await processNext();
  }
  expect(await getJob(id)).toMatchObject({ status: 'dead', attempts: 5 });
});

test('recovers a job from a crashed worker', async () => {
  const id = await addJob();
  await claimJob(); // claimed, but never finished
  await pool.query(`UPDATE jobs SET updated_at = now() - interval '1 minute'`);
  await processNext();
  expect(await getJob(id)).toMatchObject({ status: 'completed', attempts: 2 });
});