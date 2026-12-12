import { prisma } from '../config/db';
import { indexEmails } from '../services/search.service';

async function main() {
  let offset = 0;
  let indexed = 0;
  while (true) {
    const batch = await prisma.email.findMany({ orderBy: { createdAt: 'asc' }, skip: offset, take: 500 });
    if (!batch.length) break;
    await indexEmails(batch);
    indexed += batch.length;
    offset += batch.length;
  }
  console.info(`Reindexed ${indexed} emails`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());