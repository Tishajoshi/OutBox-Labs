import { Queue } from 'bullmq';
import { redis } from '../config/redis';

export const EMAIL_QUEUE = 'scheduled-emails';
export const emailQueue = new Queue(EMAIL_QUEUE, {
  connection: redis,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: { age: 7 * 24 * 60 * 60, count: 10000 },
    removeOnFail: false,
  },
});