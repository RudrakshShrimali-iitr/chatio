import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { prisma } from '../config/db.js';
import { verifyAppToken } from '../middleware/auth.js';
import type { Prisma } from '../generated/prisma/client.js';

let ioRef: Server | null = null;

interface SendMessagePayload {
  conversationId: number;
  ciphertext: string;
  nonce: string;
  ratchetHeader: Record<string, unknown>;
  x3dhHeader?: Record<string, unknown>;
}
export function attachSocketServer(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: { origin: process.env.CLIENT_URL || 'http://localhost:5173', credentials: true },
  });
ioRef=io;
  // Authenticate every WebSocket connection using app JWT
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) {
        next(new Error('Missing auth token'));
        return;
      }

      const decoded = verifyAppToken(token);
      const dbUser = await prisma.user.findUnique({
        where: { id: decoded.id },
      });
      if (!dbUser) {
        next(new Error('User not found in database'));
        return;
      }

      socket.data.userId = dbUser.id;
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });


  io.on('connection', async (socket) => {
    
      const userId = socket.data.userId as number;
void socket.join(`user:${userId}`);
    const memberships = await prisma.groupMember.findMany({
      where: { userId },
      select: { groupId: true },
    });
    for (const m of memberships) {
      void socket.join(`group:${m.groupId}`);
    }
      // Client emits this right after POST /api/groups/join or POST /api/groups
    socket.on('group:join_room', async (groupId: number) => {
      const ok = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId } },
      });
      if (ok) {
        void socket.join(`group:${groupId}`);
      }
    });

     // Step 1 of Sender Keys: relay 1:1 X3DH-encrypted SK_A to one specific member
    socket.on(
      'group:distribute_key',
      async (
        payload: {
          groupId: number;
          recipientId: number;
          ciphertext: string;
          nonce: string;
          ratchetHeader: Record<string, unknown>;
          x3dhHeader?: Record<string, unknown>;
        },
        ack?: (res: { ok: boolean; error?: string }) => void,
      ) => {
        try {
          const [senderMem, recMem] = await Promise.all([
            prisma.groupMember.findUnique({
              where: { groupId_userId: { groupId: payload.groupId, userId } },
            }),
            prisma.groupMember.findUnique({
              where: { groupId_userId: { groupId: payload.groupId, userId: payload.recipientId } },
            }),
          ]);
          if (!senderMem || !recMem) {
            ack?.({ ok: false, error: 'Both users must belong to the group' });
            return;
          }

          const saved = await prisma.groupKeyDist.create({
            data: {
              groupId: payload.groupId,
              senderId: userId,
              recipientId: payload.recipientId,
              ciphertext: payload.ciphertext,
              nonce: payload.nonce,
              ratchetHeader: payload.ratchetHeader as unknown as Prisma.InputJsonValue,
              ...(payload.x3dhHeader
                ? { x3dhHeader: payload.x3dhHeader as unknown as Prisma.InputJsonValue }
                : {}),
            },
          });

          io.to(`user:${payload.recipientId}`).emit('group:key', saved);
          ack?.({ ok: true });
        } catch (err) {
          console.error('group:distribute_key error:', err);
          ack?.({ ok: false, error: 'Failed to distribute sender key' });
        }
      },
    );

        // Step 2 of Sender Keys: save & broadcast ONLY 1 shared ciphertext to everyone
    socket.on(
      'group:send',
      async (
        payload: {
          groupId: number;
          keyGeneration: number;
          iteration: number;
          ciphertext: string;
          nonce: string;
          signature: string;
        },
        ack?: (res: { ok: boolean; error?: string; messageId?: number }) => void,
      ) => {
        try {
          const mem = await prisma.groupMember.findUnique({
            where: { groupId_userId: { groupId: payload.groupId, userId } },
          });
          if (!mem) {
            ack?.({ ok: false, error: 'Forbidden group' });
            return;
          }

          const saved = await prisma.groupMessage.create({
            data: {
              groupId: payload.groupId,
              senderId: userId,
              keyGeneration: payload.keyGeneration,
              iteration: payload.iteration,
              ciphertext: payload.ciphertext,
              nonce: payload.nonce,
              signature: payload.signature,
            },
          });

          io.to(`group:${payload.groupId}`).emit('group:message', saved);
          ack?.({ ok: true, messageId: saved.id });
        } catch (err) {
          console.error('group:send error:', err);
          ack?.({ ok: false, error: 'Failed to send group message' });
        }
      },
    );
  });

  return io;
}
export function emitToGroup(groupId: number, event: string, data: unknown): void {
  ioRef?.to(`group:${groupId}`).emit(event, data);
}

export function emitToUser(userId: number, event: string, data: unknown): void {
  ioRef?.to(`user:${userId}`).emit(event, data);
}
