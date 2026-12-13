import { NextFunction, Request, Response } from 'express';
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated?.() || !req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}