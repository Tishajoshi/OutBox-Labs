
import { Router, type NextFunction } from 'express';
import { z } from 'zod';
import { EmailStatus } from '@prisma/client';
import { prisma } from '../config/db';
import { env } from '../config/env';
import { requireAuth } from '../middlewares/auth.middleware';
import { createEtherealSender, scheduleEmails } from '../services/scheduler.service';
import { searchEmails } from '../services/search.service';
import { completeSlackConnection, createSlackState, disconnectSlack } from '../services/slack.service';

const router = Router();
const frontendUrl = env.FRONTEND_URL
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .find(Boolean) ?? '';

const scheduleSchema = z.object({
  subject: z.string().trim().min(1).max(500),
  body: z.string().min(1).max(100_000),
  recipients: z.array(z.string().email()).min(1).max(10_000),
  startAt: z.coerce.date(),
  delayBetweenMs: z.number().int().min(env.MIN_SEND_INTERVAL_MS).max(86_400_000),
  hourlyLimit: z.number().int().min(1).max(env.MAX_EMAILS_PER_HOUR_PER_SENDER),
});

router.get('/auth/google', (req, res, next: NextFunction) => {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    res.status(503).json({ error: 'Google OAuth is not configured. Add Google OAuth credentials to backend/.env.' });
    return;
  }
  next();
}, (req, res, next: NextFunction) => {
  import('../auth/passport').then(({ default: passport }) =>
    passport.authenticate('google', { scope: ['profile', 'email'] })(req, res, next)
  );
});

router.get('/auth/google/callback', (req, res, next: NextFunction) => {
  import('../auth/passport').then(({ default: passport }) =>
    passport.authenticate('google', {
      failureRedirect: `${frontendUrl}/?error=google-auth`,
    })(req, res, next)
  );
}, (_req, res) => res.redirect(frontendUrl));

router.get('/auth/me', (req, res) => {
  res.json({ user: req.user ?? null });
});

router.post('/auth/logout', (req, res, next: NextFunction) => {
  req.logout((error) => {
    if (error) return next(error);
    req.session.destroy((sessionError) => {
      if (sessionError) return next(sessionError);
      res.clearCookie('connect.sid');
      res.status(204).end();
    });
  });
});

router.get('/emails', requireAuth, async (req, res, next: NextFunction) => {
  try {
    const statusFilter = req.query.status === 'sent'
      ? { status: { in: [EmailStatus.SENT, EmailStatus.FAILED] } }
      : req.query.status === 'scheduled' ? { status: EmailStatus.SCHEDULED } : {};

    const emails = await prisma.email.findMany({
      where: { userId: req.user!.id, ...statusFilter },
      orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'desc' }],
      take: 500,
      select: {
        id: true, recipient: true, subject: true, scheduledAt: true, sentAt: true,
        status: true, error: true, createdAt: true,
      },
    });

    res.json({ emails });
  } catch (error) {
    next(error);
  }
});

router.post('/emails/schedule', requireAuth, async (req, res, next: NextFunction) => {
  try {
    const input = scheduleSchema.parse(req.body);
    const recipients = [...new Set(input.recipients.map((email) => email.trim().toLowerCase()))];
    const result = await scheduleEmails(req.user!.id, { ...input, recipients });
    res.status(202).json({ scheduled: result.scheduled, emails: result.emails });
  } catch (error) {
    next(error);
  }
});

router.get('/emails/search', requireAuth, async (req, res, next: NextFunction) => {
  try {
    const results = await searchEmails(req.user!.id, String(req.query.q ?? ''));
    const status = req.query.status === 'sent' ? ['SENT', 'FAILED'] : ['SCHEDULED'];
    res.json({ results: results.filter((item) => status.includes(String(item.status))) });
  } catch (error) {
    next(error);
  }
});

router.get('/senders', requireAuth, async (req, res, next: NextFunction) => {
  try {
    const senders = await prisma.sender.findMany({
      where: { userId: req.user!.id },
      select: { id: true, email: true, name: true, active: true, maxPerHour: true },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ senders });
  } catch (error) {
    next(error);
  }
});

router.post('/senders/ethereal', requireAuth, async (req, res, next: NextFunction) => {
  try {
    const displayName = z.string().trim().max(120).optional().parse(req.body?.name);
    res.status(201).json({ sender: await createEtherealSender(req.user!.id, displayName) });
  } catch (error) {
    next(error);
  }
});

router.get('/slack/status', requireAuth, async (req, res, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { slackWebhookUrl: true },
    });
    res.json({ connected: Boolean(user?.slackWebhookUrl) });
  } catch (error) {
    next(error);
  }
});

router.get('/slack/connect', requireAuth, async (req, res, next: NextFunction) => {
  try {
    if (!env.SLACK_CLIENT_ID || !env.SLACK_CLIENT_SECRET) {
      res.status(503).json({ error: 'Slack OAuth is not configured' });
      return;
    }

    if (!env.SLACK_REDIRECT_URI) {
      res.status(503).json({ error: 'Slack OAuth redirect URI is not configured' });
      return;
    }

    const state = await createSlackState(req.user!.id);
    const params = new URLSearchParams({
      client_id: env.SLACK_CLIENT_ID,
      scope: 'incoming-webhook',
      redirect_uri: env.SLACK_REDIRECT_URI,
      state,
    });

    res.redirect(`https://slack.com/oauth/v2/authorize?${params}`);
  } catch (error) {
    next(error);
  }
});

router.get('/slack/callback', async (req, res, next: NextFunction) => {
  try {
    if (typeof req.query.code !== 'string' || typeof req.query.state !== 'string') {
      throw new Error('Slack authorization was cancelled');
    }

    await completeSlackConnection(req.query.code, req.query.state);
    res.redirect(`${frontendUrl}/?slack=connected`);
  } catch (error) {
    next(error);
  }
});

router.delete('/slack', requireAuth, async (req, res, next: NextFunction) => {
  try {
    await disconnectSlack(req.user!.id);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

export default router;
