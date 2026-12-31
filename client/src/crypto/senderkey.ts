import type { SenderKeyRecord } from './keystore';
import {
  decryptMessage,
  deriveKeys,
  encryptMessage,
  fromBase64,
  generateIdentityKeyPair,
  sign,
  toBase64,
  utf8ToBytes,
  verify,
} from './primitives';

export interface SenderKeyDistributionPayload {
  type: 'sender_key_dist';
  groupId: number;
  keyGeneration: number;
  iteration: number;
  chainKey: string;   // Base64 32-byte current chain key
  signingPub: string; // Base64 Ed25519 public verification key
}

export interface SenderKeyPacket {
  keyGeneration: number;
  iteration: number;
  nonce: string;      // Base64
  ciphertext: string; // Base64
  signature: string;  // Base64 Ed25519 signature over ciphertext + metadata
}

const MAX_GROUP_SKIP = 100;

function kdfSenderCK(chainKey: Uint8Array): {
  nextChainKey: Uint8Array;
  messageKey: Uint8Array;
} {
  const out = deriveKeys(chainKey, undefined, 'Chatio-SenderKey-Step', 64);
  return {
    nextChainKey: out.slice(0, 32),
    messageKey: out.slice(32, 64),
  };
}
function groupAAD(groupId: number, keyGeneration: number, iteration: number): Uint8Array {
  return utf8ToBytes(JSON.stringify([groupId, keyGeneration, iteration]));
}
/** Create your own Sender Key (SK_A) for a group room. */
export function createMySenderKey(groupId: number, myUserId: number): SenderKeyRecord {
  const chainKey = crypto.getRandomValues(new Uint8Array(32));
  const signingPair = generateIdentityKeyPair();
  return {
    id: `${groupId}:${myUserId}`,
    groupId,
    senderId: myUserId,
    keyGeneration: 1,
    iteration: 0,
    chainKey,
    signingPub: signingPair.publicKey,
    signingPriv: signingPair.privateKey,
    sentToUserIds: [],
    skippedKeys: {},
  };
}
/** Package SK_A (public verification key + chain key) to send via 1:1 X3DH + Double Ratchet. */
export function exportSenderKeyDist(sk: SenderKeyRecord): string {
  const payload: SenderKeyDistributionPayload = {
    type: 'sender_key_dist',
    groupId: sk.groupId,
    keyGeneration: sk.keyGeneration,
    iteration: sk.iteration,
    chainKey: toBase64(sk.chainKey),
    signingPub: toBase64(sk.signingPub),
  };
  return JSON.stringify(payload);
}
/** Convert a received SK_A distribution JSON string into a local SenderKeyRecord. */
export function importPeerSenderKey(
  groupId: number,
  senderId: number,
  rawJson: string,
): SenderKeyRecord {
  const parsed = JSON.parse(rawJson) as SenderKeyDistributionPayload;
  if (parsed.type !== 'sender_key_dist' || parsed.groupId !== groupId) {
    throw new Error('Invalid sender key distribution payload');
  }
  return {
    id: `${groupId}:${senderId}`,
    groupId,
    senderId,
    keyGeneration: parsed.keyGeneration,
    iteration: parsed.iteration,
    chainKey: fromBase64(parsed.chainKey),
    signingPub: fromBase64(parsed.signingPub),
    sentToUserIds: [],
    skippedKeys: {},
  };
}
/** Encrypt ONE shared ciphertext for the whole group using your SK. */
export function senderKeyEncrypt(
  state: SenderKeyRecord,
  plaintext: string,
): { state: SenderKeyRecord; packet: SenderKeyPacket } {
  if (!state.signingPriv) {
    throw new Error('Missing private signing key on own SenderKeyRecord');
  }
  const { nextChainKey, messageKey } = kdfSenderCK(state.chainKey);
  const aad = groupAAD(state.groupId, state.keyGeneration, state.iteration);
  const { nonce, ciphertext } = encryptMessage(messageKey, plaintext, aad);
  // Sign (nonce + ciphertext + aad) so nobody else in the room can forge messages as you
  const sigBytes = sign(state.signingPriv, new Uint8Array([...aad, ...nonce, ...ciphertext]));
  const nextState: SenderKeyRecord = {
    ...state,
    chainKey: nextChainKey,
    iteration: state.iteration + 1,
  };
  return {
    state: nextState,
    packet: {
      keyGeneration: state.keyGeneration,
      iteration: state.iteration,
      nonce: toBase64(nonce),
      ciphertext: toBase64(ciphertext),
      signature: toBase64(sigBytes),
    },
  };
}
/** Verify signature & decrypt ONE shared ciphertext using the sender's SK. */
export function senderKeyDecrypt(
  state: SenderKeyRecord,
  packet: SenderKeyPacket,
): { state: SenderKeyRecord; plaintext: string } {
  if (packet.keyGeneration !== state.keyGeneration) {
    throw new Error(
      `Sender key generation mismatch (expected ${state.keyGeneration}, got ${packet.keyGeneration})`,
    );
  }
  const aad = groupAAD(state.groupId, packet.keyGeneration, packet.iteration);
  const nonce = fromBase64(packet.nonce);
  const ciphertext = fromBase64(packet.ciphertext);
  const sigBytes = fromBase64(packet.signature);
  if (!verify(state.signingPub, new Uint8Array([...aad, ...nonce, ...ciphertext]), sigBytes)) {
    throw new Error('Invalid group message signature! Possible spoofing.');
  }
  // 1. Out-of-order message from cached skipped key
  const cachedMK = state.skippedKeys[packet.iteration];
  if (cachedMK) {
    const plaintext = decryptMessage(cachedMK, nonce, ciphertext, aad);
    const remaining = { ...state.skippedKeys };
    delete remaining[packet.iteration];
    return { state: { ...state, skippedKeys: remaining }, plaintext };
  }
  if (packet.iteration < state.iteration) {
    throw new Error(`Duplicate or stale group message iteration ${packet.iteration}`);
  }
  if (packet.iteration - state.iteration > MAX_GROUP_SKIP) {
    throw new Error(`Exceeded MAX_GROUP_SKIP (${MAX_GROUP_SKIP})`);
  }
  // 2. Spin chainKey forward to packet.iteration
  let ck = state.chainKey;
  let iter = state.iteration;
  const skipped = { ...state.skippedKeys };
  while (iter < packet.iteration) {
    const step = kdfSenderCK(ck);
    skipped[iter] = step.messageKey;
    ck = step.nextChainKey;
    iter += 1;
  }
  const { nextChainKey, messageKey } = kdfSenderCK(ck);
  const plaintext = decryptMessage(messageKey, nonce, ciphertext, aad);
  return {
    state: {
      ...state,
      chainKey: nextChainKey,
      iteration: iter + 1,
      skippedKeys: skipped,
    },
    plaintext,
  };
}