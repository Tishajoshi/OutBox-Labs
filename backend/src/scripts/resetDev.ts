import { prisma } from '../config/db';
import { env } from '../config/env';
import { redis } from '../config/redis';
import { emailQueue } from '../queue/emailQueue';

async function main() {
  try {
    // DEV ONLY - REMOVE BEFORE SUBMISSION
    if (env.NODE_ENV !== 'development') {
      throw new Error('reset:dev can only run when NODE_ENV is development');
    }

    await emailQueue.obliterate({ force: true });
    const { count } = await prisma.email.deleteMany();
    console.info(`Deleted ${count} emails and obliterated the email queue`);
  } finally {
    await emailQueue.close();
    await prisma.$disconnect();
    await redis.quit();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});