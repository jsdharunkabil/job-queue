import { pool } from './db';
import { processNext, sleep } from './queue';

let running = true;
process.on('SIGINT', () => {
  console.log('Stopping after the current job...');
  running = false;
});

async function main() {
  console.log(`Worker ${process.pid} started`);

  while (running) {
    const worked = await processNext();
    if (!worked) await sleep(1000);
  }

  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});