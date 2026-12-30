import { Router, type Response } from 'express';
import { prisma } from '../config/db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';

const router = Router();

// Runs AFTER requireAuth calls next()
router.post('/signup', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user || !req.user.email) {
    res.status(401).json({ error: 'Authenticated user email is required' });
    return;
  }

  try {
    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { firebaseUid: req.user.uid },
          { email: req.user.email },
        ],
      },
    });

    if (existingUser) {
      res.status(409).json({ error: 'Account already exists. Please log in.' });
      return;
    }

    const user = await prisma.user.create({
      data: {
        firebaseUid: req.user.uid,
        email: req.user.email,
      },
    });

    res.status(200).json({ user });
  } catch (err) {
    console.error('Auth sync error:', err);
    res.status(500).json({ error: 'Failed to sync user' });
  }
});

router.post('/login', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user || !req.user.email) {
    res.status(401).json({ error: 'Authenticated user email is required' });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { firebaseUid: req.user.uid },
    
  })

      if (!user) {
      res.status(404).json({ error: 'Account not found. Please sign up first.' });
      return;
    }

    res.status(200).json({ user });
}catch (err) {
    console.error('Auth sync error:', err);
    res.status(500).json({ error: 'Failed to sync user' });
  }
});

router.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const user = await prisma.user.findUnique({
    where: { firebaseUid: req.user.uid },
  });

  if (!user) {
    res.status(404).json({ error: 'User not found in database' });
    return;
  }

  res.status(200).json({ user });
});

export default router;