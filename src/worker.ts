import { pool } from './db';

type Payload = Record<string, unknown>;

const handlers: Record<string, (payload: Payload) => Promise<void>> = {
  async send_email(payload) {
    if (typeof payload.to !== 'string') throw new Error('payload.to is required');
    await sleep(500); // simulate a slow email provider
    console.log(`  email sent to ${payload.to}`);
  },
};

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function claimJob() {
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
      RETURNING id, type, payload`,
  );
  return rows[0] as { id: string; type: string; payload: Payload } | undefined;
}

let running = true;
process.on('SIGINT', () => {
  console.log('Stopping after the current job...');
  running = false;
});

async function main() {
  console.log(`Worker ${process.pid} started`);

  while (running) {
    const job = await claimJob();
    if (!job) {
      await sleep(1000);
      continue;
    }

    console.log(`Worker ${process.pid} took job ${job.id}`);
    try {
      const handler = handlers[job.type];
      if (!handler) throw new Error(`no handler for ${job.type}`);
      await handler(job.payload);
      await pool.query(
        `UPDATE jobs SET status = 'completed', updated_at = now() WHERE id = $1`,
        [job.id],
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await pool.query(
        `UPDATE jobs SET status = 'dead', last_error = $2, updated_at = now() WHERE id = $1`,
        [job.id, message],
      );
      console.error(`  job ${job.id} failed: ${message}`);
    }
  }

  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});