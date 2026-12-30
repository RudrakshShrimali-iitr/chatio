
import { firebaseAuth } from './../config/firebase.js';
import type { Request, Response, NextFunction } from 'express';

export interface AuthUser{
    uid: string;
    email?:string |  undefined;
   
}
export interface AuthRequest extends Request{
    user?: AuthUser;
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
    const decoded = await firebaseAuth.verifyIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: decoded.email,
   };
    next();
  } catch (err) {
    console.error('Token verification failed:', err);
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

