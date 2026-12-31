import { getAuth } from "firebase/auth";
import { io, type Socket } from 'socket.io-client';
import { toBase64 } from '../crypto/primitives';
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
import {
  getIdentity,
  getSenderKey,
  getSession,
  saveSenderKey,
  saveSession,
} from '../crypto/keystore';
import {
  createMySenderKey,
  exportSenderKeyDist,
  importPeerSenderKey,
  senderKeyDecrypt,
  senderKeyEncrypt,
} from '../crypto/senderkey';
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
let uploadInFlight: Promise<void> | null = null;

export function ensureKeysUploaded(): Promise<void> {
  if (!uploadInFlight) {
    uploadInFlight = _ensureKeysUploadedImpl().finally(() => {
      uploadInFlight = null;
    });
  }
  return uploadInFlight;
}

export async function _ensureKeysUploadedImpl(): Promise<void> {
  const headers = await authHeaders();
  const existing = await getIdentity();

  let needsUpload = !existing;
  if (existing) {
    const countRes = await fetch('/api/keys/opk-count', { headers });
    if (countRes.ok) {
      const { count, identityKeyPub } = (await countRes.json()) as {
        count: number;
        identityKeyPub: string | null;
      };
      const localPubB64 = toBase64(existing.identityKeyPub);

      // Re-upload if low on OPKs OR if Postgres has a different/missing Identity Key!
      if (count < 5 || identityKeyPub !== localPubB64) {
        needsUpload = true;
      }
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

  if (session) {
    try {
      const { state: nextState, plaintext } = ratchetDecrypt(session, {
        header: msg.ratchetHeader,
        nonce: msg.nonce,
        ciphertext: msg.ciphertext,
      });
      await saveSession(nextState);
      return plaintext;
    } catch (err) {
      if (!msg.x3dhHeader) throw err; // No fresh handshake -> real error
    }
  }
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

  const { state: nextState, plaintext } = ratchetDecrypt(session, {
    header: msg.ratchetHeader,
    nonce: msg.nonce,
    ciphertext: msg.ciphertext,
  });
  await saveSession(nextState);
  return plaintext;
}

export interface GroupKeyDistWire {
  id: number;
  groupId: number;
  senderId: number;
  recipientId: number;
  ciphertext: string;
  nonce: string;
  ratchetHeader: RatchetHeader;
  x3dhHeader?: X3DHInitHeader | null;
}

export interface GroupWireMessage {
  id: number;
  groupId: number;
  senderId: number;
  keyGeneration: number;
  iteration: number;
  ciphertext: string;
  nonce: string;
  signature: string;
  createdAt: string;
}

function markKeyDistProcessed(distId: number): boolean {
  const key = 'chatio_processed_kd';
  const list = JSON.parse(localStorage.getItem(key) || '[]') as number[];
  if (list.includes(distId)) return false;
  localStorage.setItem(key, JSON.stringify([...list.slice(-200), distId]));
  return true;
}

function isKeyDistProcessed(distId: number): boolean {
  const list = JSON.parse(localStorage.getItem('chatio_processed_kd') || '[]') as number[];
  return list.includes(distId);
}

/** Receive & unwrap a peer's Sender Key (SK) sent over 1:1 X3DH + Double Ratchet. */
export async function receiveGroupKeyDist(dist: GroupKeyDistWire): Promise<void> {
  if (isKeyDistProcessed(dist.id)) return;

  const jsonPayload = await receiveEncryptedMessage({
    id: dist.id,
    conversationId: dist.groupId,
    senderId: dist.senderId,
    ciphertext: dist.ciphertext,
    nonce: dist.nonce,
    ratchetHeader: dist.ratchetHeader,
    x3dhHeader: dist.x3dhHeader ?? null,
    createdAt: '',
  });

  const peerSK = importPeerSenderKey(dist.groupId, dist.senderId, jsonPayload);
  await saveSenderKey(peerSK);
  markKeyDistProcessed(dist.id);
}

/** Distribute SK_A via 1:1 X3DH to any new members, then send ONE shared ciphertext. */

const groupSendQueues = new Map<number, Promise<void>>();

export function sendGroupMessage(
  socket: Socket,
  groupId: number,
  myUserId: number,
  memberIds: number[],
  plaintext: string,
): Promise<void> {
  const prev = groupSendQueues.get(groupId) ?? Promise.resolve();
  const next = prev.then(() =>
    _sendGroupMessageImpl(socket, groupId, myUserId, memberIds, plaintext),
  );
  // Keep queue alive even if one send fails
  groupSendQueues.set(groupId, next.catch(() => {}));
  return next;
}


export async function _sendGroupMessageImpl(
  socket: Socket,
  groupId: number,
  myUserId: number,
  memberIds: number[],
  plaintext: string,
): Promise<void> {
  let mySK = await getSenderKey(groupId, myUserId);
  if (!mySK) {
    mySK = createMySenderKey(groupId, myUserId);
  }

  const missingMembers = memberIds.filter(
    (uid) => uid !== myUserId && !mySK!.sentToUserIds.includes(uid),
  );

  // Step 1: Send SK_A via 1:1 X3DH + Double Ratchet ONLY to members who don't have it yet
  if (missingMembers.length > 0) {
    const distJson = exportSenderKeyDist(mySK);
    const headers = await authHeaders();

    for (const peerUserId of missingMembers) {
      const peerKey = String(peerUserId);
      let session = await getSession(peerKey);
      let x3dhHeader: X3DHInitHeader | undefined;

      if (!session) {
        const res = await fetch(`/api/keys/${peerUserId}`, { headers });
        if (!res.ok) {
          throw new Error(`Could not fetch pre-key bundle for user #${peerUserId}`);
        }
        const peerBundle = (await res.json()) as PeerPreKeyBundle;
        const x3dhRes = await initiateX3DH(peerBundle);
        session = initAliceSession(peerKey, x3dhRes.sharedSecret, x3dhRes.bobSpkPub);
        x3dhHeader = x3dhRes.header;
      }

      const { state: nextSession, packet } = ratchetEncrypt(session, distJson);
      await saveSession(nextSession);

      await new Promise<void>((resolve, reject) => {
        socket.emit(
          'group:distribute_key',
          {
            groupId,
            recipientId: peerUserId,
            ciphertext: packet.ciphertext,
            nonce: packet.nonce,
            ratchetHeader: packet.header,
            ...(x3dhHeader ? { x3dhHeader } : {}),
          },
          (ack?: { ok: boolean; error?: string }) => {
            if (ack?.ok) resolve();
            else reject(new Error(ack?.error || 'Key distribution failed'));
          },
        );
      });

      mySK = { ...mySK, sentToUserIds: [...mySK.sentToUserIds, peerUserId] };
    }
  }

  // Step 2: Encrypt the actual message ONLY ONCE using SK_A
  const { state: nextSK, packet } = senderKeyEncrypt(mySK, plaintext);
  await saveSenderKey(nextSK);

  await new Promise<void>((resolve, reject) => {
    socket.emit(
      'group:send',
      {
        groupId,
        keyGeneration: packet.keyGeneration,
        iteration: packet.iteration,
        ciphertext: packet.ciphertext,
        nonce: packet.nonce,
        signature: packet.signature,
      },
      (ack?: { ok: boolean; error?: string }) => {
        if (ack?.ok) resolve();
        else reject(new Error(ack?.error || 'Group send failed'));
      },
    );
  });
}

/** Decrypt ONE shared group ciphertext using the sender's saved SK. */
export async function receiveGroupMessage(msg: GroupWireMessage): Promise<string> {
  const peerSK = await getSenderKey(msg.groupId, msg.senderId);
  if (!peerSK) {
    throw new Error(`Missing Sender Key from user #${msg.senderId} in group #${msg.groupId}`);
  }

  const { state: nextSK, plaintext } = senderKeyDecrypt(peerSK, {
    keyGeneration: msg.keyGeneration,
    iteration: msg.iteration,
    nonce: msg.nonce,
    ciphertext: msg.ciphertext,
    signature: msg.signature,
  });

  await saveSenderKey(nextSK);
  return plaintext;
}
