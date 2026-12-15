import app from './app';
import { env } from './config/env';
import { prisma } from './config/db';
import { redis } from './config/redis';
import { reconcileScheduledEmails } from './services/scheduler.service';

const PORT = Number(process.env.PORT ?? env.PORT);
const server = app.listen(PORT, '0.0.0.0');
server.on('listening', () => {
  console.info(`API listening on 0.0.0.0:${PORT}`);
});
server.on('error', (error) => {
  console.error('Could not start API server', error);
  process.exit(1);
});
void reconcileScheduledEmails().then((count) => {
  console.info(`Reconciled ${count} scheduled email jobs`);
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