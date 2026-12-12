import app from './app';
import { env } from './config/env';
import { prisma } from './config/db';
import { redis } from './config/redis';
import { reconcileScheduledEmails } from './services/scheduler.service';

const server = app.listen(env.PORT);
void reconcileScheduledEmails().then((count) => {
  console.info(`Reconciled ${count} scheduled email jobs`);
  console.info(`API listening on http://localhost:${env.PORT}`);
}).catch(async (error) => {
  console.error('Could not reconcile scheduled email jobs', error);
  server.close();
  await prisma.$disconnect();
  redis.disconnect();
  process.exitCode = 1;
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
  await redis.quit();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);