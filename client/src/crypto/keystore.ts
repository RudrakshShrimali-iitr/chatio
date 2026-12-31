import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export interface IdentityRecord {
  id: 'self';
  identityKeyPub: Uint8Array;
  identityKeyPriv: Uint8Array;
  signedPreKeyId: number;
  signedPreKeyPub: Uint8Array;
  signedPreKeyPriv: Uint8Array;
}

export interface OneTimePreKeyRecord {
  keyId: number;
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}

export interface RatchetSessionRecord {
  peerId: string;
  rootKey: Uint8Array;
  dhSelfPriv: Uint8Array;
  dhSelfPub: Uint8Array;
  dhRemotePub: Uint8Array | null;
  sendChainKey: Uint8Array | null;
  recvChainKey: Uint8Array | null;
  sendCount: number;
  recvCount: number;
  prevSendCount: number;
  skippedKeys: Record<string, Uint8Array>;
}
export interface SenderKeyRecord {
  id: string; // "${groupId}:${senderId}"
  groupId: number;
  senderId: number;
  keyGeneration: number;
  iteration: number;
  chainKey: Uint8Array;
  signingPub: Uint8Array;
  signingPriv?: Uint8Array;    // Only present for YOUR own sender key
  sentToUserIds: number[];     // Tracks who already received your SK
  skippedKeys: Record<number, Uint8Array>; // For out-of-order group msgs
}

interface ChatioKeyDB extends DBSchema {
  identity: {
    key: string;
    value: IdentityRecord;
  };
  prekeys: {
    key: number;
    value: OneTimePreKeyRecord;
  };
  sessions: {
    key: string;
    value: RatchetSessionRecord;
  };
   senderKeys: {
    key: string;
    value: SenderKeyRecord;
  };
}

const DB_NAME = 'chatio-e2ee-db';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<ChatioKeyDB>> | null = null;

function getDb(): Promise<IDBPDatabase<ChatioKeyDB>> {
  if (!dbPromise) {
    dbPromise = openDB<ChatioKeyDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('identity')) {
          db.createObjectStore('identity', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('prekeys')) {
          db.createObjectStore('prekeys', { keyPath: 'keyId' });
        }
        if (!db.objectStoreNames.contains('sessions')) {
          db.createObjectStore('sessions', { keyPath: 'peerId' });
        }
        if (!db.objectStoreNames.contains('senderKeys')) {
  db.createObjectStore('senderKeys', { keyPath: 'id' });
}
      },
    });
  }
  return dbPromise;
}

// --- Identity & Signed Pre-Key ---
export async function saveIdentity(record: IdentityRecord): Promise<void> {
  const db = await getDb();
  await db.put('identity', record);
}

export async function getIdentity(): Promise<IdentityRecord | undefined> {
  const db = await getDb();
  return db.get('identity', 'self');
}

// --- One-Time Pre-Keys (Batch Save + Single-Use Pop) ---
export async function saveOneTimePreKeys(keys: OneTimePreKeyRecord[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('prekeys', 'readwrite');
  for (const k of keys) {
    await tx.store.put(k);
  }
  await tx.done;
}

export async function consumeOneTimePreKey(
  keyId: number,
): Promise<OneTimePreKeyRecord | undefined> {
  const db = await getDb();
  const tx = db.transaction('prekeys', 'readwrite');
  const record = await tx.store.get(keyId);
  if (record) {
    await tx.store.delete(keyId); // Single-use: burn immediately!
  }
  await tx.done;
  return record;
}

// --- Per-Chat Double Ratchet Sessions ---
export async function saveSession(session: RatchetSessionRecord): Promise<void> {
  const db = await getDb();
  await db.put('sessions', session);
}

export async function getSession(peerId: string): Promise<RatchetSessionRecord | undefined> {
  const db = await getDb();
  return db.get('sessions', peerId);
}
// --- Group Sender Keys (SK) ---
export async function saveSenderKey(record: SenderKeyRecord): Promise<void> {
  const db = await getDb();
  await db.put('senderKeys', record);
}

export async function getSenderKey(
  groupId: number,
  senderId: number,
): Promise<SenderKeyRecord | undefined> {
  const db = await getDb();
  return db.get('senderKeys', `${groupId}:${senderId}`);
}