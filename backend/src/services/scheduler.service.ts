import { Email, Sender } from '@prisma/client';
import { prisma } from '../config/db';
import { emailQueue } from '../queue/emailQueue';
import { indexEmails, indexEmail } from './search.service';
import { env } from '../config/env';

type ScheduleInput = {
  subject: string;
  body: string;
  recipients: string[];
  startAt: Date;
  delayBetweenMs: number;
  hourlyLimit: number;
};

function senderResponse(sender: Sender, alreadyConnected: boolean) {
  return {
    id: sender.id,
    email: sender.email,
    name: sender.name,
    maxPerHour: sender.maxPerHour,
    alreadyConnected,
  };
}

function isUniqueConstraintError(error: unknown): error is { code: string } {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

export async function scheduleEmails(userId: string, input: ScheduleInput) {
  const senders = await prisma.sender.findMany({ where: { userId, active: true }, orderBy: { createdAt: 'asc' } });
  if (!senders.length) throw new Error('Add an active sender before scheduling emails');
  if (input.startAt.getTime() < Date.now()) throw new Error('Start time must be in the future');

  const entries = input.recipients.map((recipient, index) => {
    const sender = senders[index % senders.length];
    const scheduledAt = new Date(input.startAt.getTime() + index * input.delayBetweenMs);
    return {
      userId,
      senderId: sender.id,
      recipient,
      subject: input.subject,
      body: input.body,
      scheduledAt,
      hourlyLimit: Math.min(input.hourlyLimit, sender.maxPerHour ?? env.MAX_EMAILS_PER_HOUR_PER_SENDER),
    };
  });

  const created: Email[] = [];
  for (let offset = 0; offset < entries.length; offset += 500) {
    const batch = entries.slice(offset, offset + 500);
    const result = await prisma.email.createManyAndReturn({ data: batch });
    created.push(...result);
  }

  try {
    await emailQueue.addBulk(created.map((email) => ({
      name: 'send-email',
      data: { emailId: email.id },
      opts: {
        jobId: email.id,
        delay: Math.max(0, email.scheduledAt.getTime() - Date.now()),
      },
    })));
  } catch (error) {
    await prisma.email.updateMany({
      where: { id: { in: created.map((email) => email.id) }, status: 'SCHEDULED' },
      data: { status: 'FAILED', error: 'Queue insertion failed' },
    });
    throw error;
  }

  await indexEmails(created);
  return { scheduled: created.length, emails: created };
}

export async function createEtherealSender(userId: string, displayName?: string) {
  const activeSender = await prisma.sender.findFirst({
    where: { userId, active: true },
    orderBy: { createdAt: 'asc' },
  });
  if (activeSender) return senderResponse(activeSender, true);

  const productionEmail = env.NODE_ENV === 'production' ? process.env.EMAIL_FROM?.trim() : undefined;
  if (env.NODE_ENV === 'production' && !productionEmail) {
    throw new Error('EMAIL_FROM is required to configure a production sender');
  }

  if (productionEmail) {
    const existingSender = await prisma.sender.findUnique({
      where: { userId_email: { userId, email: productionEmail } },
    });
    if (existingSender) {
      const sender = existingSender.active
        ? existingSender
        : await prisma.sender.update({ where: { id: existingSender.id }, data: { active: true } });
      return senderResponse(sender, true);
    }
  }

  let email: string;
  let smtpUser = '';
  let smtpPass = '';
  if (productionEmail) {
    email = productionEmail;
  } else {
    const account = await import('nodemailer').then(({ default: nodemailer }) => nodemailer.createTestAccount());
    email = account.user;
    smtpUser = account.user;
    smtpPass = account.pass;
  }

  try {
    const sender: Sender = await prisma.sender.create({
      data: {
        userId,
        email,
        name: displayName,
        smtpUser,
        smtpPass,
        active: true,
      },
    });
    return senderResponse(sender, false);
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;

    const existingSender = await prisma.sender.findUnique({
      where: { userId_email: { userId, email } },
    }) ?? await prisma.sender.findFirst({
      where: { userId, active: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!existingSender) throw error;

    const sender = existingSender.active
      ? existingSender
      : await prisma.sender.update({ where: { id: existingSender.id }, data: { active: true } });
    return senderResponse(sender, true);
  }
}

export async function reconcileScheduledEmails() {
  const pending = await prisma.email.findMany({
    where: { status: 'SCHEDULED' },
    select: { id: true, scheduledAt: true },
    orderBy: { scheduledAt: 'asc' },
  });
  for (let offset = 0; offset < pending.length; offset += 500) {
    const batch = pending.slice(offset, offset + 500);
    await emailQueue.addBulk(batch.map((email) => ({
      name: 'send-email',
      data: { emailId: email.id },
      opts: {
        jobId: email.id,
        delay: Math.max(0, email.scheduledAt.getTime() - Date.now()),
      },
    })));
  }
  return pending.length;
}