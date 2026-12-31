import 'dotenv/config';
import { createServer } from 'node:http';
import cors from 'cors';
import express from 'express';
import authRouter from './routes/auth.js';
import keysRouter from './routes/keys.js';
import chatsRouter  from './routes/chats.js';
import { attachSocketServer } from './routes/socket.js';
import { create } from 'node:domain';

import groupRouter from './routes/group.js';
const app = express();
const httpServer = createServer(app);
const PORT = process.env.PORT || 5001;

app.use(cors({ origin: process.env.CLIENT_URL ||'http://localhost:5173', credentials: true }));
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.use('/api/auth', authRouter);
app.use('/api/keys', keysRouter);
app.use('/api/chats', chatsRouter);

app.use('/api/groups', groupRouter);
attachSocketServer(httpServer);
httpServer.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});