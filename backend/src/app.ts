import express, { ErrorRequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import session from 'express-session';
import connectRedis from 'connect-redis';
import { createBullBoard } from '@bull-board/api';
import { ExpressAdapter } from '@bull-board/express';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { env } from './config/env';
import { emailQueue } from './queue/emailQueue';
import passport from './auth/passport';
import apiRoutes from './routes';
import { redis } from './config/redis';

const app = express();
const RedisStore = connectRedis(session);
if (env.NODE_ENV === 'production') app.set('trust proxy', 1);
const boardAdapter = new ExpressAdapter();
boardAdapter.setBasePath('/admin/queues');
createBullBoard({ queues: [new BullMQAdapter(emailQueue)], serverAdapter: boardAdapter });

app.use(helmet({ crossOriginResourcePolicy: false }));
const allowedOrigins = env.FRONTEND_URL
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);
app.use(cors({
  origin: (origin, callback) => {
    const vercelPreviewOrigin = origin?.match(/^https:\/\/[^/]+\.vercel\.app$/);
    if (!origin || allowedOrigins.includes(origin) || vercelPreviewOrigin) {
      callback(null, true);
      return;
    }
    callback(new Error(`Origin ${origin} is not allowed by CORS`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['content-type'],
}));
app.use(express.json({ limit: '2mb' }));
app.use(session({
  name: 'reachinbox.sid',
  secret: env.SESSION_SECRET,
  store: new RedisStore({ client: redis }),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
    secure: env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  },
}));
app.use(passport.initialize());
app.use(passport.session());

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/admin/queues', (req, res, next) => {
  const basic = req.get('authorization');
  let authorized = false;
  if (env.ADMIN_USER && env.ADMIN_PASS && basic?.startsWith('Basic ')) {
    const credentials = Buffer.from(basic.slice(6), 'base64').toString();
    const separator = credentials.indexOf(':');
    const user = credentials.slice(0, separator);
    const pass = credentials.slice(separator + 1);
    authorized = separator >= 0 &&
      user === env.ADMIN_USER &&
      pass === env.ADMIN_PASS;
  }
  authorized = authorized || Boolean(req.isAuthenticated?.() && req.user);
  if (!authorized) {
    res.set('WWW-Authenticate', 'Basic realm="ReachInbox Queue Dashboard"');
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