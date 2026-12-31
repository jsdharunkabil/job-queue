import { pool } from './db';

type Payload = Record<string, unknown>;
export type Job = {
  id: string;
  type: string;
  payload: Payload;
  attempts: number;
  max_attempts: number;
};

// a job stuck in 'processing' this long is treated as abandoned
export const LEASE_SECONDS = 30;

const handlers: Record<string, (payload: Payload) => Promise<void>> = {
  async send_email(payload) {
    if (typeof payload.to !== 'string') throw new Error('payload.to is required');
    // simulate a slow email provider; delayMs lets us test crashes
    await sleep(Number(payload.delayMs ?? 500));
    console.log(`  email sent to ${payload.to}`);
  },
};

export function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export async function recoverStuckJobs() {
  const { rows } = await pool.query(
    `UPDATE jobs
        SET status = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'pending' END,
            last_error = 'worker timed out', updated_at = now()
      WHERE status = 'processing'
        AND updated_at < now() - make_interval(secs => $1)
      RETURNING id`,
    [LEASE_SECONDS],
  );
  for (const row of rows) console.log(`Recovered stuck job ${row.id}`);
}

export async function claimJob() {
  const { rows } = await pool.query(
    `UPDATE jobs
        SET status = 'processing', attempts = attempts + 1, updated_at = now()
      WHERE id = (
        SELECT id FROM jobs
         WHERE status = 'pending' AND run_at <= now()
         ORDER BY run_at, id
         FOR UPDATE SKIP LOCKED
         LIMIT 1
      )
      RETURNING id, type, payload, attempts, max_attempts`,
  );
  return rows[0] as Job | undefined;
}

// The attempts check stops a slow, timed-out worker from overwriting a newer run
export async function completeJob(job: Job) {
  await pool.query(
    `UPDATE jobs SET status = 'completed', updated_at = now()
      WHERE id = $1 AND status = 'processing' AND attempts = $2`,
    [job.id, job.attempts],
  );
}

export async function handleFailure(job: Job, message: string) {
  const dead = job.attempts >= job.max_attempts;
  const delay = 2 ** job.attempts; // 2, 4, 8, 16 seconds

  await pool.query(
    `UPDATE jobs
        SET status = $3, last_error = $4,
            run_at = now() + make_interval(secs => $5), updated_at = now()
      WHERE id = $1 AND status = 'processing' AND attempts = $2`,
    [job.id, job.attempts, dead ? 'dead' : 'pending', message, dead ? 0 : delay],
  );
  console.error(
    dead
      ? `  job ${job.id} is dead: ${message}`
      : `  job ${job.id} failed (attempt ${job.attempts}), retrying in ${delay}s`,
  );
}

// Handles one job. Returns false if there was nothing to do.
export async function processNext() {
  await recoverStuckJobs();
  const job = await claimJob();
  if (!job) return false;

  console.log(`Worker ${process.pid} took job ${job.id}`);
  try {
    const handler = handlers[job.type];
    if (!handler) throw new Error(`no handler for ${job.type}`);
    await handler(job.payload);
    await completeJob(job);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await handleFailure(job, message);
  }
  return true;
}

export async function runWorker(isRunning: () => boolean) {
  while (isRunning()) {
    try {
      if (!(await processNext())) await sleep(1000);
    } catch (err) {
      // e.g. the database is briefly unreachable: wait and try again
      console.error('worker error:', err);
      await sleep(5000);
    }
  }
}