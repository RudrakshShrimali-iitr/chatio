import { Router, type Response } from 'express';
import { prisma } from '../config/db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';

interface BundleBody {
  identityKeyPub: string;
  signedPreKeyId: number;
  signedPreKeyPub: string;
  signedPreKeySig: string;
  oneTimePreKeys?: Array<{ keyId: number; publicKey: string }>;
}
const router = Router();

// Upload/rotate caller's public Identity Key, Signed Pre-Key, and batch of OPKs
router.post('/bundle', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const body = req.body as Partial<BundleBody>;
  if (
    !body.identityKeyPub ||
    typeof body.signedPreKeyId !== 'number' ||
    !body.signedPreKeyPub ||
    !body.signedPreKeySig
  ) {
    res.status(400).json({ error: 'Invalid pre-key bundle payload' });
    return;
  }

  try {
    const me = await prisma.user.findUnique({
      where: { firebaseUid: req.user.uid },
    });
    if (!me) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    await prisma.$transaction(async (tx) => {
      const prev = await tx.keyBundle.findUnique({ where: { userId: me.id } });
if (prev && prev.identityKeyPub !== body.identityKeyPub) {
  await tx.oneTimePreKey.deleteMany({ where: { userId: me.id } });
}

      await tx.keyBundle.upsert({
        where: { userId: me.id },
        update: {
          identityKeyPub: body.identityKeyPub!,
          signedPreKeyId: body.signedPreKeyId!,
          signedPreKeyPub: body.signedPreKeyPub!,
          signedPreKeySig: body.signedPreKeySig!,
        },
        create: {
          userId: me.id,
          identityKeyPub: body.identityKeyPub!,
          signedPreKeyId: body.signedPreKeyId!,
          signedPreKeyPub: body.signedPreKeyPub!,
          signedPreKeySig: body.signedPreKeySig!,
        },
      });

      if (body.oneTimePreKeys && body.oneTimePreKeys.length > 0) {
        await tx.oneTimePreKey.createMany({
          data: body.oneTimePreKeys.map((k) => ({
            userId: me.id,
            keyId: k.keyId,
            publicKey: k.publicKey,
          })),
          skipDuplicates: true,
        });
      }
    });

    res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Upload bundle error:', err);
    res.status(500).json({ error: 'Failed to upload pre-key bundle' });
  }
});

// Check how many OPKs caller still has left (must sit BEFORE /:targetUserId!)
router.get('/opk-count', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
    const me = await prisma.user.findUnique({
    where: { firebaseUid: req.user.uid },
  });
  if (!me) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const [count, kb] = await Promise.all([
  prisma.oneTimePreKey.count({ where: { userId: me.id } }),
  prisma.keyBundle.findUnique({ where: { userId: me.id }, select: { identityKeyPub: true } }),
]);
res.status(200).json({ count, identityKeyPub: kb?.identityKeyPub ?? null });

});

// Fetch peer's public bundle AND atomically pop 1 One-Time Pre-Key
router.get('/:targetUserId', requireAuth, async (req: AuthRequest, res: Response) => {
  const targetUserId = Number(req.params.targetUserId);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    res.status(400).json({ error: 'Invalid targetUserId' });
    return;
  }

  try {
    const bundle = await prisma.$transaction(async (tx) => {
      const kb = await tx.keyBundle.findUnique({
        where: { userId: targetUserId },
      });
      if (!kb) return null;

      const opk = await tx.oneTimePreKey.findFirst({
        where: { userId: targetUserId },
        orderBy: { id: 'asc' },
      });
      if (opk) {
        await tx.oneTimePreKey.delete({ where: { id: opk.id } });
      }

      return {
        userId: targetUserId,
        identityKeyPub: kb.identityKeyPub,
        signedPreKeyId: kb.signedPreKeyId,
        signedPreKeyPub: kb.signedPreKeyPub,
        signedPreKeySig: kb.signedPreKeySig,
        oneTimePreKey: opk ? { keyId: opk.keyId, publicKey: opk.publicKey } : null,
      };
    });

    if (!bundle) {
      res.status(404).json({ error: 'Target user has no pre-key bundle yet' });
      return;
    }

    res.status(200).json(bundle);
  } catch (err) {
    console.error('Fetch bundle error:', err);
    res.status(500).json({ error: 'Failed to fetch pre-key bundle' });
  }
});

export default router;