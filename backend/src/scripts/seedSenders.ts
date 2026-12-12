import { prisma } from '../config/db';
import nodemailer from 'nodemailer';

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
  for (const sender of existingSenders) {
    console.info(`Skipped sender ${sender.email}`);
  }

  const existingEmails = new Set(existingSenders.map((sender) => sender.email));
  let senderCount = existingSenders.length;
  while (senderCount < 3) {
    const account = await nodemailer.createTestAccount();
    if (existingEmails.has(account.user)) {
      console.info(`Skipped sender ${account.user}`);
      continue;
    }
    await prisma.sender.create({
      data: {
        userId,
        email: account.user,
        name: `Ethereal sender ${senderCount + 1}`,
        smtpUser: account.user,
        smtpPass: account.pass,
      },
    });
    existingEmails.add(account.user);
    senderCount += 1;
    console.info(`Created sender ${account.user}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());