import { Router, type Response } from 'express';
import { prisma } from '../config/db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';

const router = Router();

// List other registered users (with E2EE key bundles) so you can start a chat
router.get('/users', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const users = await prisma.user.findMany({
      where: {
        firebaseUid: { not: req.user.uid },
        keyBundle: { isNot: null },
      },
      select: { id: true, email: true },
    });
    res.status(200).json({ users });
  } catch (err) {
    console.error('List users error:', err);
    res.status(500).json({ error: 'Failed to list users' });
  }
});

// Get or create a 1:1 conversation with peerUserId
router.post('/', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const peerUserId = Number((req.body as { peerUserId?: unknown }).peerUserId);
  if (!Number.isInteger(peerUserId) || peerUserId <= 0) {
    res.status(400).json({ error: 'Invalid peerUserId' });
    return;
  }

  try {
    const me = await prisma.user.findUnique({
      where: { firebaseUid: req.user.uid },
    });
    if (!me || me.id === peerUserId) {
      res.status(400).json({ error: 'Invalid conversation participants' });
      return;
    }

    const userAId = Math.min(me.id, peerUserId);
    const userBId = Math.max(me.id, peerUserId);

    const conversation = await prisma.conversation.upsert({
      where: { userAId_userBId: { userAId, userBId } },
      update: {},
      create: { userAId, userBId },
    });

    res.status(200).json({ conversation });
  } catch (err) {
    console.error('Create conversation error:', err);
    res.status(500).json({ error: 'Failed to open conversation' });
  }
});

// Fetch encrypted message history (only if caller is a participant)
router.get('/:conversationId/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const conversationId = Number(req.params.conversationId);
  if (!Number.isInteger(conversationId) || conversationId <= 0) {
    res.status(400).json({ error: 'Invalid conversationId' });
    return;
  }

  try {
    const me = await prisma.user.findUnique({
      where: { firebaseUid: req.user.uid },
    });
    const conv = await prisma.conversation.findUnique({
      where: { id: conversationId },
    });

    if (!me || !conv || (conv.userAId !== me.id && conv.userBId !== me.id)) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }

    const messages = await prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
    });

    res.status(200).json({ messages });
  } catch (err) {
    console.error('Fetch messages error:', err);
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

export default router;