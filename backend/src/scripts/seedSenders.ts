import { prisma } from '../config/db';
import nodemailer from 'nodemailer';

async function main() {
  const userId = process.env.SEED_USER_ID;
  if (!userId) throw new Error('Set SEED_USER_ID to an existing Google-authenticated user id');
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new Error('SEED_USER_ID was not found');

  for (let index = 0; index < 3; index += 1) {
    const account = await nodemailer.createTestAccount();
    await prisma.sender.create({
      data: {
        userId,
        email: account.user,
        name: `Ethereal sender ${index + 1}`,
        smtpUser: account.user,
        smtpPass: account.pass,
      },
    });
    console.info(`Created sender ${account.user}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());