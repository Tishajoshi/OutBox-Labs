import { prisma } from '../config/db';

interface EtherealAccount {
  user: string;
  pass: string;
  smtp: {
    host: string;
    port: number;
    secure: boolean;
  };
}

async function main() {
  const userId = process.env.SEED_USER_ID;
  if (!userId) throw new Error('Set SEED_USER_ID to an existing Google-authenticated user id');
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new Error('SEED_USER_ID was not found');

  const existingSenders = await prisma.sender.findMany({
    where: { userId },
    select: { email: true },
    orderBy: { createdAt: 'asc' },
  });
  const initialSenderCount = existingSenders.length;
  if (initialSenderCount >= 3) {
    console.info(`User already has ${initialSenderCount} senders (minimum is 3).`);
    console.info(`Summary: ${initialSenderCount} existing, 0 created, ${initialSenderCount} total.`);
    return;
  }

  const existingEmails = new Set(existingSenders.map((sender) => sender.email));
  let senderCount = initialSenderCount;
  let attemptCount = 0;
  const maxAttempts = 10;

  while (senderCount < 3 && attemptCount < maxAttempts) {
    attemptCount += 1;

    let account: EtherealAccount;
    try {
      const response = await fetch('https://api.ethereal.email/user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requestor: 'reachinbox-scheduler',
          version: '1.0.0',
        }),
      });

      if (!response.ok) {
        throw new Error(`Ethereal API returned HTTP ${response.status}`);
      }

      account = await response.json() as EtherealAccount;
      if (
        !account.user ||
        !account.pass ||
        !account.smtp?.host ||
        typeof account.smtp.port !== 'number' ||
        typeof account.smtp.secure !== 'boolean'
      ) {
        throw new Error('Ethereal API returned an incomplete account');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Failed to create Ethereal account (attempt ${attemptCount}/${maxAttempts}): ${message}`);
      continue;
    }

    if (existingEmails.has(account.user)) {
      console.info(`Skipped sender ${account.user}`);
      continue;
    }

    try {
      await prisma.sender.create({
        data: {
          userId,
          email: account.user,
          name: `Ethereal sender ${senderCount + 1}`,
          smtpUser: account.user,
          smtpPass: account.pass,
        },
      });
    } catch (error) {
      existingEmails.add(account.user);
      const prismaError = error as { code?: string };
      if (prismaError.code === 'P2002') {
        console.info(`Skipped sender ${account.user}`);
        continue;
      }
      throw error;
    }

    existingEmails.add(account.user);
    senderCount += 1;
    console.info(`Created sender ${account.user}`);
  }

  const createdCount = senderCount - initialSenderCount;
  if (senderCount < 3) {
    console.warn(
      `Stopped after ${attemptCount} attempts: ${senderCount} of 3 senders exist; ${createdCount} were created.`,
    );
  }
  console.info(
    `Summary: ${initialSenderCount} existing, ${createdCount} created, ${senderCount} total.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());