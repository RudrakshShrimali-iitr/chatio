
import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
const JWT_SECRET = process.env.JWT_SECRET || 'dev-local-jwt-secret';
export interface AuthUser {
  id: number;
  email: string;
}
export interface AuthRequest extends Request{
    user?: AuthUser;
}

export function signAppToken(user: AuthUser): string {
  return jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, {
    expiresIn: '7d',
  });
}
export function verifyAppToken(token: string): AuthUser {
  const decoded = jwt.verify(token, JWT_SECRET);
  if (
    typeof decoded === 'string' ||
    typeof decoded.id !== 'number' ||
    typeof decoded.email !== 'string'
  ) {
    throw new Error('Invalid token payload');
  }
  return { id: decoded.id, email: decoded.email };
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
    const authHeader = req.headers.authorization;
    if(!authHeader || !authHeader.startsWith('Bearer ')){
        res.status(401).json({error:'Unauthorized'});
        return;
    }   
    const token = authHeader.slice(7).trim();
    if (!token) {
    res.status(401).json({ error: 'Missing bearer token' });
    return;
  }
  try {
   
    req.user = verifyAppToken(token);
    next();
  } catch (err) {
    console.error('Token verification failed:', err);
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

