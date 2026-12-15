import { DelayedError, Job } from 'bullmq';
import { prisma } from '../../config/db';
import { env } from '../../config/env';
import { indexEmail } from '../../services/search.service';
import { sendEmail } from '../../services/mailer.service';
import { reserveSenderCapacity } from '../../services/rateLimiter.service';
import { notifyRateLimit } from '../../services/slack.service';

export async function processEmailJob(job: Job<{ emailId: string }>, token?: string) {
  const email = await prisma.email.findUnique({
    where: { id: job.data.emailId },
    include: { sender: true },
  });
  if (!email || email.status !== 'SCHEDULED') return;

  const capacity = await reserveSenderCapacity(email.senderId, email.hourlyLimit);
  if (!capacity.allowed) {
    const hourKey = new Date().toISOString().slice(0, 13);
    console.info(`Rate-limited email job ${email.id}; deferred until ${capacity.nextAvailableAt.toISOString()}`);
    try {
      await notifyRateLimit(email.userId, email.sender.id, email.sender.email, hourKey);
    } catch (error) {
      console.error('Slack rate-limit notification failed', error);
    }
    await prisma.email.update({ where: { id: email.id }, data: { scheduledAt: capacity.nextAvailableAt } });
    await indexEmail({ ...email, scheduledAt: capacity.nextAvailableAt });
    if (!token) throw new Error('BullMQ lock token is required to defer a job');
    await job.moveToDelayed(capacity.nextAvailableAt.getTime(), token);
    throw new DelayedError();
  }

  const claimed = await prisma.email.updateMany({
    where: { id: email.id, status: 'SCHEDULED' },
    data: { status: 'SENDING', error: null },
  });
  if (!claimed.count) return;

  try {
    await sendEmail(email.sender, email.recipient, email.subject, email.body);
    const sent = await prisma.email.update({
      where: { id: email.id },
      data: { status: 'SENT', sentAt: new Date(), error: null },
    });
    await indexEmail(sent);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SMTP delivery failed';
    console.error(`Email ${email.id} failed`, {
      emailId: email.id,
      recipient: email.recipient,
      error: message,
      cause: error,
    });
    const failed = await prisma.email.update({
      where: { id: email.id },
      data: { status: 'FAILED', error: message },
    });
    await indexEmail(failed);
    throw error;
  }
}