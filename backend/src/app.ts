import express, { ErrorRequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import session from 'express-session';
import { createBullBoard } from '@bull-board/api';
import { ExpressAdapter } from '@bull-board/express';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { env } from './config/env';
import { emailQueue } from './queue/emailQueue';
import passport from './auth/passport';
import apiRoutes from './routes';

const app = express();
const boardAdapter = new ExpressAdapter();
boardAdapter.setBasePath('/admin/queues');
createBullBoard({ queues: [new BullMQAdapter(emailQueue)], serverAdapter: boardAdapter });

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use(session({
  name: 'reachinbox.sid',
  secret: env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: env.NODE_ENV === 'production', maxAge: 7 * 24 * 60 * 60 * 1000 },
}));
app.use(passport.initialize());
app.use(passport.session());

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/admin/queues', (req, res, next) => {
  if (!req.isAuthenticated?.()) {
    res.status(401).send('Authentication required');
    return;
  }
  next();
}, boardAdapter.getRouter());
app.use('/api', apiRoutes);

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  console.error(error);
  if (error?.name === 'ZodError') {
    res.status(400).json({ error: 'Invalid request', details: error.issues });
    return;
  }
  const message = error instanceof Error ? error.message : 'Unexpected server error';
  res.status(message.includes('must be in the future') || message.includes('Add an active sender') ? 400 : 500).json({ error: message });
};
app.use(errorHandler);

export default app;