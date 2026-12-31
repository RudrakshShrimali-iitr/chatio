import { randomBytes } from 'node:crypto';
import { Router, type Response } from 'express';
import { prisma } from '../config/db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { emitToGroup } from './socket.js';

const router = Router();

router.post('/', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const name = String((req.body as { name?: unknown }).name ?? '').trim() || 'Encrypted Room';

  try {
    const me = await prisma.user.findUnique({ where: { firebaseUid: req.user.uid } });
    if (!me) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const inviteCode = randomBytes(6).toString('hex');

    const group = await prisma.$transaction(async (tx) => {
      const created = await tx.group.create({
        data: { name, creatorId: me.id, inviteCode },
      });
      await tx.groupMember.create({
        data: { groupId: created.id, userId: me.id },
      });
      return tx.group.findUnique({
        where: { id: created.id },
        include: {
          members: { include: { user: { select: { id: true, email: true } } } },
        },
      });
    });

    res.status(201).json({ group });
  } catch (err) {
    console.error('Create group error:', err);
    res.status(500).json({ error: 'Failed to create group' });
  }
});

// 2. Join a room via inviteCode (must be logged in!)
router.post('/join', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const code = String((req.body as { code?: unknown }).code ?? '').trim();
  if (!code) {
    res.status(400).json({ error: 'Invite code is required' });
    return;
  }

  try {
    const me = await prisma.user.findUnique({ where: { firebaseUid: req.user.uid } });
    if (!me) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const found = await prisma.group.findUnique({ where: { inviteCode: code } });
    if (!found) {
      res.status(404).json({ error: 'Invalid or expired group invite link' });
      return;
    }

    await prisma.groupMember.upsert({
      where: { groupId_userId: { groupId: found.id, userId: me.id } },
      update: {},
      create: { groupId: found.id, userId: me.id },
    });

    const group = await prisma.group.findUnique({
      where: { id: found.id },
      include: {
        members: { include: { user: { select: { id: true, email: true } } } },
      },
    });

    emitToGroup(found.id, 'group:member_joined', {
      groupId: found.id,
      member: { id: me.id, email: me.email },
    });

    res.status(200).json({ group });
  } catch (err) {
    console.error('Join group error:', err);
    res.status(500).json({ error: 'Failed to join group' });
  }
});

router.get('/', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const me = await prisma.user.findUnique({ where: { firebaseUid: req.user.uid } });
    if (!me) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const groups = await prisma.group.findMany({
      where: { members: { some: { userId: me.id } } },
      include: {
        members: { include: { user: { select: { id: true, email: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.status(200).json({ groups, myUserId: me.id });
  } catch (err) {
    console.error('List groups error:', err);
    res.status(500).json({ error: 'Failed to fetch groups' });
  }
});

// 4. Fetch pending Sender Keys for me + shared ciphertexts when opening a room
router.get('/:groupId/sync', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const groupId = Number(req.params.groupId);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    res.status(400).json({ error: 'Invalid groupId' });
    return;
  }

  try {
    const me = await prisma.user.findUnique({ where: { firebaseUid: req.user.uid } });
    if (!me) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const membership = await prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: me.id } },
    });
    if (!membership) {
      res.status(403).json({ error: 'You are not a member of this group' });
      return;
    }

    const [keyDists, messages] = await Promise.all([
      prisma.groupKeyDist.findMany({
        where: { groupId, recipientId: me.id },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.groupMessage.findMany({
        where: { groupId },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    res.status(200).json({ keyDists, messages });
  } catch (err) {
    console.error('Group sync error:', err);
    res.status(500).json({ error: 'Failed to sync group messages' });
  }
});

export default router;
