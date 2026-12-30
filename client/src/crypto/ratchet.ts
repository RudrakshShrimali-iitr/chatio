
import type { RatchetSessionRecord } from './keystore.js';
import {
  decryptMessage,
  deriveKeys,
  dh,
  encryptMessage,
  fromBase64,
  generateDhKeyPair,
  toBase64,
  utf8ToBytes,
} from './primitives.js';

export interface RatchetHeader {
  dhPub: string; // Base64 X25519 public key
  pn: number;    // Previous chain length
  n: number;     // Message number in current chain
}

export interface RatchetCipherPacket {
  header: RatchetHeader;
  nonce: string;      // Base64 24-byte XChaCha20 nonce
  ciphertext: string; // Base64 ciphertext + Poly1305 tag
}

const MAX_SKIP = 100;

/** Root KDF: mixes current RootKey (salt) + DH secret -> [newRootKey (32B), newChainKey (32B)] */
function kdfRK(rootKey: Uint8Array, dhOut: Uint8Array): { rootKey: Uint8Array; chainKey: Uint8Array } {
  const derived = deriveKeys(dhOut, rootKey, 'Chatio-RK-Step', 64);
  return {
    rootKey: derived.slice(0, 32),
    chainKey: derived.slice(32, 64),
  };
}

/** Chain KDF: steps ChainKey forward -> [nextChainKey (32B), oneTimeMessageKey (32B)] */
function kdfCK(chainKey: Uint8Array): { nextChainKey: Uint8Array; messageKey: Uint8Array } {
  const derived = deriveKeys(chainKey, undefined, 'Chatio-CK-Step', 64);
  return {
    nextChainKey: derived.slice(0, 32),
    messageKey: derived.slice(32, 64),
  };
}

/** Deterministic AAD bytes so tampering with dhPub, pn, or n breaks decryption. */
function serializeHeaderAAD(header: RatchetHeader): Uint8Array {
  return utf8ToBytes(JSON.stringify([header.dhPub, header.pn, header.n]));
}

/** Initialize Double Ratchet on Alice (initiator) side right after initiateX3DH(). */
export function initAliceSession(
  peerId: string,
  sharedSecret: Uint8Array,
  bobSpkPub: Uint8Array,
): RatchetSessionRecord {
  const dhSelf = generateDhKeyPair();
  const { rootKey, chainKey } = kdfRK(sharedSecret, dh(dhSelf.privateKey, bobSpkPub));

  return {
    peerId,
    rootKey,
    dhSelfPriv: dhSelf.privateKey,
    dhSelfPub: dhSelf.publicKey,
    dhRemotePub: bobSpkPub,
    sendChainKey: chainKey,
    recvChainKey: null,
    sendCount: 0,
    recvCount: 0,
    prevSendCount: 0,
    skippedKeys: {},
  };
}

/** Initialize Double Ratchet on Bob (responder) side right after respondX3DH(). */
export function initBobSession(
  peerId: string,
  sharedSecret: Uint8Array,
  bobSpkPub: Uint8Array,
  bobSpkPriv: Uint8Array,
): RatchetSessionRecord {
  return {
    peerId,
    rootKey: sharedSecret,
    dhSelfPriv: bobSpkPriv,
    dhSelfPub: bobSpkPub,
    dhRemotePub: null,
    sendChainKey: null,
    recvChainKey: null,
    sendCount: 0,
    recvCount: 0,
    prevSendCount: 0,
    skippedKeys: {},
  };
}

/** Encrypt one outgoing plaintext message and advance the sending ratchet. */
export function ratchetEncrypt(
  state: RatchetSessionRecord,
  plaintext: string,
): { state: RatchetSessionRecord; packet: RatchetCipherPacket } {
  if (!state.sendChainKey) {
    throw new Error('Send chain not initialized yet.');
  }

  const { nextChainKey, messageKey } = kdfCK(state.sendChainKey);
  const header: RatchetHeader = {
    dhPub: toBase64(state.dhSelfPub),
    pn: state.prevSendCount,
    n: state.sendCount,
  };

  const { nonce, ciphertext } = encryptMessage(
    messageKey,
    plaintext,
    serializeHeaderAAD(header),
  );

  const nextState: RatchetSessionRecord = {
    ...state,
    sendChainKey: nextChainKey,
    sendCount: state.sendCount + 1,
  };

  return {
    state: nextState,
    packet: {
      header,
      nonce: toBase64(nonce),
      ciphertext: toBase64(ciphertext),
    },
  };
}

/** Advance recvChainKey up to `until` and stash intermediate MessageKeys for late arrivals. */
function skipMessageKeys(state: RatchetSessionRecord, until: number): RatchetSessionRecord {
  if (state.recvCount + MAX_SKIP < until) {
    throw new Error(`Exceeded MAX_SKIP (${MAX_SKIP}) messages.`);
  }
  if (!state.recvChainKey || !state.dhRemotePub) {
    return state;
  }

  let ck = state.recvChainKey;
  let nr = state.recvCount;
  const dhKeyB64 = toBase64(state.dhRemotePub);
  const skippedKeys = { ...state.skippedKeys };

  while (nr < until) {
    const step = kdfCK(ck);
    skippedKeys[`${dhKeyB64}:${nr}`] = step.messageKey;
    ck = step.nextChainKey;
    nr += 1;
  }

  return { ...state, recvChainKey: ck, recvCount: nr, skippedKeys };
}

/** Perform one full DH Ratchet step when peer sends a fresh dhPub. */
function dhRatchetStep(
  state: RatchetSessionRecord,
  remoteDhPub: Uint8Array,
): RatchetSessionRecord {
  const prevSendCount = state.sendCount;
  const recvStep = kdfRK(state.rootKey, dh(state.dhSelfPriv, remoteDhPub));

  const newDhSelf = generateDhKeyPair();
  const sendStep = kdfRK(recvStep.rootKey, dh(newDhSelf.privateKey, remoteDhPub));

  return {
    ...state,
    prevSendCount,
    sendCount: 0,
    recvCount: 0,
    dhRemotePub: remoteDhPub,
    recvChainKey: recvStep.chainKey,
    dhSelfPriv: newDhSelf.privateKey,
    dhSelfPub: newDhSelf.publicKey,
    sendChainKey: sendStep.chainKey,
    rootKey: sendStep.rootKey,
  };
}

/** Decrypt one incoming packet (supports DH ratchet flips + out-of-order delivery). */
export function ratchetDecrypt(
  state: RatchetSessionRecord,
  packet: RatchetCipherPacket,
): { state: RatchetSessionRecord; plaintext: string } {
  const aad = serializeHeaderAAD(packet.header);
  const nonce = fromBase64(packet.nonce);
  const ciphertext = fromBase64(packet.ciphertext);

  // 1. Check if this packet matches a previously skipped MessageKey
  const skipId = `${packet.header.dhPub}:${packet.header.n}`;
  const cachedKey = state.skippedKeys[skipId];
  if (cachedKey) {
    const plaintext = decryptMessage(cachedKey, nonce, ciphertext, aad);
    const remaining = { ...state.skippedKeys };
    delete remaining[skipId];
    return { state: { ...state, skippedKeys: remaining }, plaintext };
  }

  // 2. If peer rotated their DH key (or this is Bob's very first recv), advance DH ratchet
  let nextState = state;
  const currentRemoteB64 = nextState.dhRemotePub ? toBase64(nextState.dhRemotePub) : null;
  if (packet.header.dhPub !== currentRemoteB64) {
    nextState = skipMessageKeys(nextState, packet.header.pn);
    nextState = dhRatchetStep(nextState, fromBase64(packet.header.dhPub));
  }

  // 3. Spin recvChain forward to packet.header.n (stashing any skipped keys before n)
  nextState = skipMessageKeys(nextState, packet.header.n);
  if (!nextState.recvChainKey) {
    throw new Error('Receive chain not initialized.');
  }

  const { nextChainKey, messageKey } = kdfCK(nextState.recvChainKey);
  const plaintext = decryptMessage(messageKey, nonce, ciphertext, aad);

  return {
    state: {
      ...nextState,
      recvChainKey: nextChainKey,
      recvCount: nextState.recvCount + 1,
    },
    plaintext,
  };
}