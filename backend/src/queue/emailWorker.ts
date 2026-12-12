import { Worker } from 'bullmq';
import { env } from '../config/env';
import { redis } from '../config/redis';
import { EMAIL_QUEUE } from './emailQueue';
import { processEmailJob } from './processors/sendEmail.processor';

export const emailWorker = new Worker(EMAIL_QUEUE, processEmailJob, {
  connection: redis,
  concurrency: env.WORKER_CONCURRENCY,
  ...(env.MIN_SEND_INTERVAL_MS > 0 ? { limiter: { max: 1, duration: env.MIN_SEND_INTERVAL_MS } } : {}),
});

emailWorker.on('completed', (job) => console.info(`Email job ${job.id} completed`));
emailWorker.on('failed', (job, error) => console.error(`Email job ${job?.id} failed`, error));