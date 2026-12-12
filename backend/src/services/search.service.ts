import { Email } from '@prisma/client';
import { EMAIL_INDEX, elastic } from '../config/elastic';
import { prisma } from '../config/db';

type SearchEmail = Pick<Email, 'id' | 'userId' | 'recipient' | 'subject' | 'body' | 'status' | 'scheduledAt' | 'sentAt'>;

export async function indexEmail(email: Email) {
  try {
    await elastic.index({
      index: EMAIL_INDEX,
      id: email.id,
      document: {
        id: email.id,
        userId: email.userId,
        recipient: email.recipient,
        subject: email.subject,
        body: email.body,
        status: email.status,
        scheduledAt: email.scheduledAt,
        sentAt: email.sentAt,
      },
      refresh: 'wait_for',
    });
  } catch (error) {
    console.error('Email indexing failed; database remains authoritative', error);
  }
}

export async function indexEmails(emails: Email[]) {
  if (!emails.length) return;
  try {
    const operations = emails.flatMap((email) => [
      { index: { _index: EMAIL_INDEX, _id: email.id } },
      {
        id: email.id,
        userId: email.userId,
        recipient: email.recipient,
        subject: email.subject,
        body: email.body,
        status: email.status,
        scheduledAt: email.scheduledAt,
        sentAt: email.sentAt,
      },
    ]);
    await elastic.bulk({ operations, refresh: false });
  } catch (error) {
    console.error('Email bulk indexing failed; database remains authoritative', error);
  }
}

export async function searchEmails(userId: string, query: string) {
  try {
    const result = await elastic.search({
      index: EMAIL_INDEX,
      query: {
        bool: {
          filter: [{ term: { 'userId.keyword': userId } }],
          must: query.trim()
            ? [{ multi_match: { query, fields: ['recipient', 'subject', 'body'] } }]
            : [{ match_all: {} }],
        },
      },
      sort: [{ scheduledAt: 'desc' }],
      size: 100,
    });
    return result.hits.hits.flatMap((hit) => hit._source ? [hit._source as SearchEmail] : []);
  } catch (error) {
    console.warn('Elasticsearch search unavailable; using database fallback', error);
    return prisma.email.findMany({
      where: {
        userId,
        ...(query.trim() ? {
          OR: [
            { recipient: { contains: query, mode: 'insensitive' } },
            { subject: { contains: query, mode: 'insensitive' } },
            { body: { contains: query, mode: 'insensitive' } },
          ],
        } : {}),
      },
      orderBy: { scheduledAt: 'desc' },
      take: 100,
    });
  }
}