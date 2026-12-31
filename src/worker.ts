import { pool } from './db';
import { runWorker } from './queue';

let running = true;
const stop = () => {
  console.log('Stopping after the current job...');
  running = false;
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

console.log(`Worker ${process.pid} started`);
runWorker(() => running).then(() => pool.end());