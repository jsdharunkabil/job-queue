import { app } from './app';
import { runWorker } from './queue';

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`API listening on ${port}`));

// For hosts without free background workers: run a worker inside the API process
if (process.env.RUN_WORKER === 'true') {
  console.log('Worker running inside the API process');
  runWorker(() => true);
}