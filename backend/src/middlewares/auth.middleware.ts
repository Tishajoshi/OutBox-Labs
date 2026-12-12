import { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/db';
import { env } from '../config/env';

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  // DEV ONLY - REMOVE BEFORE SUBMISSION
  const devUserId = req.get('x-dev-user-id');
  if (env.NODE_ENV === 'development' && devUserId !== undefined) {
    const user = devUserId
      ? await prisma.user.findUnique({
        where: { id: devUserId },
        select: { id: true, email: true, name: true, avatar: true },
      })
      : null;
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    req.user = user;
    next();
    return;
  }

  if (!req.isAuthenticated?.() || !req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}