import { prisma } from './config/db';
import { redis } from './config/redis';
import { reconcileScheduledEmails } from './services/scheduler.service';

let closeWorker: (() => Promise<void>) | undefined;
void reconcileScheduledEmails().then(async (count) => {
  const { emailWorker } = await import('./queue/emailWorker');
  closeWorker = () => emailWorker.close();
  console.info(`Reconciled ${count} scheduled email jobs`);
}).catch(async (error) => {
  console.error('Could not reconcile scheduled email jobs', error);
  await prisma.$disconnect();
  redis.disconnect();
  process.exitCode = 1;
});

async function shutdown() {
  await closeWorker?.();
  await prisma.$disconnect();
  await redis.quit();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);