import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { prisma } from '../config/db.js';
import { firebaseAuth } from '../config/firebase.js';
import type { Prisma } from '../generated/prisma/client.js';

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

  // Authenticate every WebSocket connection using Firebase ID token
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) {
        next(new Error('Missing auth token'));
        return;
      }

      const decoded = await firebaseAuth.verifyIdToken(token);
      const dbUser = await prisma.user.findUnique({
        where: { firebaseUid: decoded.uid },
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
  io.on('connection', (socket) => {
    const userId = socket.data.userId as number;
    void socket.join(`user:${userId}`);

    socket.on(
      'message:send',
      async (
        payload: SendMessagePayload,
        ack?: (res: { ok: boolean; error?: string; messageId?: number }) => void,
      ) => {
        try {
          const conv = await prisma.conversation.findUnique({
            where: { id: payload.conversationId },
          });
          if (!conv || (conv.userAId !== userId && conv.userBId !== userId)) {
            ack?.({ ok: false, error: 'Forbidden conversation' });
            return;
          }

          const saved = await prisma.message.create({
            data: {
              conversationId: payload.conversationId,
              senderId: userId,
              ciphertext: payload.ciphertext,
              nonce: payload.nonce,
              ratchetHeader: payload.ratchetHeader as unknown as Prisma.InputJsonValue,
              ...(payload.x3dhHeader
                ? { x3dhHeader: payload.x3dhHeader as unknown as Prisma.InputJsonValue }
                : {}),
            },
          });

          const recipientId = conv.userAId === userId ? conv.userBId : conv.userAId;
          io.to(`user:${recipientId}`).emit('message:new', saved);
          ack?.({ ok: true, messageId: saved.id });
        } catch (err) {
          console.error('Socket message:send error:', err);
          ack?.({ ok: false, error: 'Failed to store/relay message' });
        }
      },
    );
  });

  return io;
}