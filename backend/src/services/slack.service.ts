import { randomBytes } from 'node:crypto';
import { prisma } from '../config/db';
import { redis } from '../config/redis';
import { env } from '../config/env';

export async function createSlackState(userId: string) {
  const state = randomBytes(24).toString('hex');
  await redis.set(`slack-oauth:${state}`, userId, 'EX', 600);
  return state;
}

export async function completeSlackConnection(code: string, state: string) {
  const userId = await redis.getdel(`slack-oauth:${state}`);
  if (!userId) throw new Error('Slack authorization state expired or invalid');
  if (!env.SLACK_CLIENT_ID || !env.SLACK_CLIENT_SECRET) throw new Error('Slack OAuth is not configured');
  if (!env.SLACK_REDIRECT_URI) throw new Error('Slack OAuth redirect URI is not configured');

  const response = await fetch('https://slack.com/api/oauth.v2.access', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.SLACK_CLIENT_ID,
      client_secret: env.SLACK_CLIENT_SECRET,
      code,
      redirect_uri: env.SLACK_REDIRECT_URI,
    }),
  });
  const result = await response.json() as {
    ok: boolean;
    error?: string;
    team?: { id: string };
    incoming_webhook?: { url: string };
  };
  if (!result.ok || !result.incoming_webhook?.url) {
    throw new Error(`Slack connection failed: ${result.error ?? 'incoming webhook was not granted'}`);
  }
  await prisma.user.update({
    where: { id: userId },
    data: { slackWebhookUrl: result.incoming_webhook.url, slackTeamId: result.team?.id },
  });
}

export async function disconnectSlack(userId: string) {
  await prisma.user.update({ where: { id: userId }, data: { slackWebhookUrl: null, slackTeamId: null } });
}

export async function notifyRateLimit(userId: string, senderId: string, senderEmail: string, hourKey: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { slackWebhookUrl: true } });
  if (!user?.slackWebhookUrl) return;
  const alertKey = `slack-rate-alert:${userId}:${senderId}:${hourKey}`;
  const firstHit = await redis.set(alertKey, '1', 'EX', 7200, 'NX');
  if (firstHit !== 'OK') return;
  const response = await fetch(user.slackWebhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: `Hourly email limit reached for ${senderEmail}. Remaining messages are queued for the next hour.` }),
  });
  if (!response.ok) {
    await redis.del(alertKey);
    throw new Error(`Slack webhook returned HTTP ${response.status}`);
  }
}