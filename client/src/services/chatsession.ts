import { getAuth } from "firebase/auth";
import { io, type Socket } from 'socket.io-client';
import { getIdentity, getSession, saveSession } from '../crypto/keystore';
import {
  initAliceSession,
  initBobSession,
  ratchetDecrypt,
  ratchetEncrypt,
  type RatchetHeader,
} from '../crypto/ratchet';
import {
  initiateX3DH,
  prepareLocalPreKeyBundle,
  respondX3DH,
  type PeerPreKeyBundle,
  type X3DHInitHeader,
} from '../crypto/x3dh';

export interface EncryptedWireMessage {
  id: number;
  conversationId: number;
  senderId: number;
  ciphertext: string;
  nonce: string;
  ratchetHeader: RatchetHeader;
  x3dhHeader?: X3DHInitHeader | null;
  createdAt: string;
}

async function authHeaders(): Promise<Record<string, string>> {
  const user = getAuth().currentUser;
  if (!user) throw new Error('Not logged in');
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}
/** Upload local IK + SPK + OPKs if first time or running low on OPKs. */
export async function ensureKeysUploaded(): Promise<void> {
  const headers = await authHeaders();
  const existing = await getIdentity();

  let needsUpload = !existing;
  if (!needsUpload) {
    const countRes = await fetch('/api/keys/opk-count', { headers });
    if (countRes.ok) {
      const { count } = (await countRes.json()) as { count: number };
      if (count < 5) needsUpload = true;
    }
  }

  if (!needsUpload) return;

  const bundle = await prepareLocalPreKeyBundle(20);
  const uploadRes = await fetch('/api/keys/bundle', {
    method: 'POST',
    headers,
    body: JSON.stringify(bundle),
  });
  if (!uploadRes.ok) {
    throw new Error('Failed to upload E2EE key bundle');
  }
}

/** Connect authenticated Socket.IO client directly to backend port 5000 (or Vite proxy). */
export async function connectChatSocket(): Promise<Socket> {
  const user = getAuth().currentUser;
  if (!user) throw new Error('Not logged in');
  const token = await user.getIdToken();

  return io(import.meta.env.VITE_API_URL || 'http://localhost:5001', {
    auth: { token },
  });
}
export async function sendEncryptedMessage(
  socket: Socket,
  peerUserId: number,
  conversationId: number,
  plaintext: string,
): Promise<void> {
  const peerKey = String(peerUserId);
  let session = await getSession(peerKey);
  let x3dhHeader: X3DHInitHeader | undefined;

  if (!session) {
    const headers = await authHeaders();
    const res = await fetch(`/api/keys/${peerUserId}`, { headers });
    if (!res.ok) {
      throw new Error('Could not fetch recipient pre-key bundle');
    }
    const peerBundle = (await res.json()) as PeerPreKeyBundle;
    const x3dhResult = await initiateX3DH(peerBundle);
    session = initAliceSession(peerKey, x3dhResult.sharedSecret, x3dhResult.bobSpkPub);
    x3dhHeader = x3dhResult.header;
  }

  const { state: nextState, packet } = ratchetEncrypt(session, plaintext);
  await saveSession(nextState);

  await new Promise<void>((resolve, reject) => {
    socket.emit(
      'message:send',
      {
        conversationId,
        ciphertext: packet.ciphertext,
        nonce: packet.nonce,
        ratchetHeader: packet.header,
        ...(x3dhHeader ? { x3dhHeader } : {}),
      },
      (ack?: { ok: boolean; error?: string }) => {
        if (ack?.ok) resolve();
        else reject(new Error(ack?.error || 'Message relay failed'));
      },
    );
  });
}
/** Decrypt an incoming message (running X3DH responder automatically on Message #1). */
export async function receiveEncryptedMessage(
  msg: EncryptedWireMessage,
): Promise<string> {
  const peerKey = String(msg.senderId);
  let session = await getSession(peerKey);

  if (!session) {
    if (!msg.x3dhHeader) {
      throw new Error('Missing X3DH handshake header for new conversation');
    }
    const myIdentity = await getIdentity();
    if (!myIdentity) {
      throw new Error('Local identity keys missing');
    }
    const sk = await respondX3DH(msg.x3dhHeader);
    session = initBobSession(
      peerKey,
      sk,
      myIdentity.signedPreKeyPub,
      myIdentity.signedPreKeyPriv,
    );
  }

  const { state: nextState, plaintext } = ratchetDecrypt(session, {
    header: msg.ratchetHeader,
    nonce: msg.nonce,
    ciphertext: msg.ciphertext,
  });
  await saveSession(nextState);
  return plaintext;
}
