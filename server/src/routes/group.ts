import { randomBytes } from 'node:crypto';
import { Router, type Response } from 'express';
import { prisma } from '../config/db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { emitToGroup, emitToUser } from './socket.js';

const router = Router();

router.post('/', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const name = String((req.body as { name?: unknown }).name ?? '').trim() || 'Encrypted Room';

  try {
    const me = await prisma.user.findUnique({ where: { id: req.user.id } });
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

// 2. Join a room via inviteCode — requires host approval unless already a member or the creator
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
    const me = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!me) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const found = await prisma.group.findUnique({ where: { inviteCode: code } });
    if (!found) {
      res.status(404).json({ error: 'Invalid or expired group invite link' });
      return;
    }

    // Already a member or is the creator → auto-approve
    const existingMember = await prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId: found.id, userId: me.id } },
    });
    if (existingMember || found.creatorId === me.id) {
      const group = await prisma.group.findUnique({
        where: { id: found.id },
        include: {
          members: { include: { user: { select: { id: true, email: true } } } },
        },
      });
      res.status(200).json({ status: 'approved', group });
      return;
    }

    // Check for an existing join request
    const existingRequest = await prisma.groupJoinRequest.findUnique({
      where: { groupId_userId: { groupId: found.id, userId: me.id } },
    });

    if (existingRequest && existingRequest.status === 'APPROVED') {
      // Was previously approved but somehow not a member — upsert membership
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
      res.status(200).json({ status: 'approved', group });
      return;
    }

    if (existingRequest && existingRequest.status === 'DENIED') {
      res.status(403).json({ status: 'denied', error: 'Access declined by host' });
      return;
    }

    // Create or re-open a PENDING request
    const request = await prisma.groupJoinRequest.upsert({
      where: { groupId_userId: { groupId: found.id, userId: me.id } },
      update: { status: 'PENDING' },
      create: { groupId: found.id, userId: me.id, status: 'PENDING' },
    });

    // Notify the host via socket
    emitToUser(found.creatorId, 'group:join_request', {
      id: request.id,
      requestId: request.id,
      groupId: found.id,
      groupName: found.name,
      requester: { id: me.id, email: me.email },
    });

    res.status(200).json({ status: 'pending', requestId: request.id, groupName: found.name });
  } catch (err) {
    console.error('Join group error:', err);
    res.status(500).json({ error: 'Failed to join group' });
  }
});

// 3. List all pending join requests for groups where the current user is the creator (host)
router.get('/requests', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const requests = await prisma.groupJoinRequest.findMany({
      where: {
        status: 'PENDING',
        group: { creatorId: req.user.id },
      },
      include: {
        group: { select: { id: true, name: true } },
        user: { select: { id: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.status(200).json({ requests });
  } catch (err) {
    console.error('List requests error:', err);
    res.status(500).json({ error: 'Failed to fetch requests' });
  }
});

// 4. Host decides on a join request (approve or deny)
router.post('/requests/:requestId/decide', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const requestId = Number(req.params.requestId);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    res.status(400).json({ error: 'Invalid requestId' });
    return;
  }

  const decision = String((req.body as { decision?: unknown }).decision ?? '').trim();
  if (decision !== 'approve' && decision !== 'deny') {
    res.status(400).json({ error: 'Decision must be "approve" or "deny"' });
    return;
  }

  try {
    const joinRequest = await prisma.groupJoinRequest.findUnique({
      where: { id: requestId },
      include: { group: true, user: { select: { id: true, email: true } } },
    });

    if (!joinRequest) {
      res.status(404).json({ error: 'Join request not found' });
      return;
    }

    if (joinRequest.group.creatorId !== req.user.id) {
      res.status(403).json({ error: 'Only the room host can decide on join requests' });
      return;
    }

    if (joinRequest.status !== 'PENDING') {
      res.status(400).json({ error: 'This request has already been decided' });
      return;
    }

    if (decision === 'approve') {
      await prisma.$transaction(async (tx) => {
        await tx.groupMember.upsert({
          where: { groupId_userId: { groupId: joinRequest.groupId, userId: joinRequest.userId } },
          update: {},
          create: { groupId: joinRequest.groupId, userId: joinRequest.userId },
        });
        await tx.groupJoinRequest.update({
          where: { id: requestId },
          data: { status: 'APPROVED' },
        });
      });

      // Notify the group that a new member joined (triggers E2EE Sender Key sharing on client)
      emitToGroup(joinRequest.groupId, 'group:member_joined', {
        groupId: joinRequest.groupId,
        member: { id: joinRequest.userId, email: joinRequest.user.email },
      });

      // Notify the requester they were approved
      emitToUser(joinRequest.userId, 'group:join_approved', {
        groupId: joinRequest.groupId,
        groupName: joinRequest.group.name,
      });

      res.status(200).json({ status: 'approved' });
    } else {
      await prisma.groupJoinRequest.update({
        where: { id: requestId },
        data: { status: 'DENIED' },
      });

      // Notify the requester they were denied
      emitToUser(joinRequest.userId, 'group:join_denied', {
        groupId: joinRequest.groupId,
        groupName: joinRequest.group.name,
      });

      res.status(200).json({ status: 'denied' });
    }
  } catch (err) {
    console.error('Decide request error:', err);
    res.status(500).json({ error: 'Failed to process request' });
  }
});

router.get('/', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const me = await prisma.user.findUnique({ where: { id: req.user.id } });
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

// 6. Fetch pending Sender Keys for me + shared ciphertexts when opening a room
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
    const me = await prisma.user.findUnique({ where: { id: req.user.id } });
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