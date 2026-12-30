import {
  getIdentity,
  consumeOneTimePreKey,
  saveIdentity,
  saveOneTimePreKeys,
  type OneTimePreKeyRecord,
} from './keystore';
import {
  concatBytes,
  deriveKeys,
  dh,
  edPrivToX25519,
  edPubToX25519,
  fromBase64,
  generateDhKeyPair,
  generateIdentityKeyPair,
  sign,
  toBase64,
  verify,
} from './primitives';

export interface PublicBundleUpload {
  identityKeyPub: string;
  signedPreKeyId: number;
  signedPreKeyPub: string;
  signedPreKeySig: string;
  oneTimePreKeys: Array<{ keyId: number; publicKey: string }>;
}

export interface PeerPreKeyBundle {
  userId: number;
  identityKeyPub: string;
  signedPreKeyId: number;
  signedPreKeyPub: string;
  signedPreKeySig: string;
  oneTimePreKey: { keyId: number; publicKey: string } | null;
}

export interface X3DHInitHeader {
  ikPub: string; // Alice's Ed25519 Identity public key (Base64)
  ekPub: string; // Alice's X25519 Ephemeral public key (Base64)
  spkId: number;
  opkId?: number;
}

const X3DH_INFO = 'Chatio-X3DH-v1';
const F_PADDING = new Uint8Array(32).fill(0xff); // Signal spec domain separator

/** Ensure local IK + SPK + batch of OPKs exist in IndexedDB; return public upload payload. */
export async function prepareLocalPreKeyBundle(opkCount = 20): Promise<PublicBundleUpload> {
  let identity = await getIdentity();
  if (!identity) {
    const ik = generateIdentityKeyPair();
    const spk = generateDhKeyPair();
    identity = {
      id: 'self',
      identityKeyPub: ik.publicKey,
      identityKeyPriv: ik.privateKey,
      signedPreKeyId: 1,
      signedPreKeyPub: spk.publicKey,
      signedPreKeyPriv: spk.privateKey,
    };
    await saveIdentity(identity);
  }

  const spkSig = sign(identity.identityKeyPriv, identity.signedPreKeyPub);

  const opkRecords: OneTimePreKeyRecord[] = [];
  const baseId = Math.floor(Math.random() * 1_000_000_000);
  for (let i = 0; i < opkCount; i++) {
    const kp = generateDhKeyPair();
    opkRecords.push({
      keyId: baseId + i,
      publicKey: kp.publicKey,
      privateKey: kp.privateKey,
    });
  }
  await saveOneTimePreKeys(opkRecords);

  return {
    identityKeyPub: toBase64(identity.identityKeyPub),
    signedPreKeyId: identity.signedPreKeyId,
    signedPreKeyPub: toBase64(identity.signedPreKeyPub),
    signedPreKeySig: toBase64(spkSig),
    oneTimePreKeys: opkRecords.map((k) => ({
      keyId: k.keyId,
      publicKey: toBase64(k.publicKey),
    })),
  };
}

/** Alice side: verify Bob's bundle, compute 32-byte shared secret SK + handshake header. */
export async function initiateX3DH(
  peerBundle: PeerPreKeyBundle,
): Promise<{ sharedSecret: Uint8Array; header: X3DHInitHeader; bobSpkPub: Uint8Array }> {
  const myIdentity = await getIdentity();
  if (!myIdentity) {
    throw new Error('Local identity keys missing. Generate/upload your bundle first.');
  }

  const bobIkEdPub = fromBase64(peerBundle.identityKeyPub);
  const bobSpkPub = fromBase64(peerBundle.signedPreKeyPub);
  const bobSpkSig = fromBase64(peerBundle.signedPreKeySig);

  if (!verify(bobIkEdPub, bobSpkPub, bobSpkSig)) {
    throw new Error('Invalid SignedPreKey signature! Possible MITM tampering.');
  }

  const ek = generateDhKeyPair();
  const myIkXPriv = edPrivToX25519(myIdentity.identityKeyPriv);
  const bobIkXPub = edPubToX25519(bobIkEdPub);

  const dh1 = dh(myIkXPriv, bobSpkPub);
  const dh2 = dh(ek.privateKey, bobIkXPub);
  const dh3 = dh(ek.privateKey, bobSpkPub);

  const dhParts = [F_PADDING, dh1, dh2, dh3];
  const header: X3DHInitHeader = {
    ikPub: toBase64(myIdentity.identityKeyPub),
    ekPub: toBase64(ek.publicKey),
    spkId: peerBundle.signedPreKeyId,
  };

  if (peerBundle.oneTimePreKey) {
    const bobOpkPub = fromBase64(peerBundle.oneTimePreKey.publicKey);
    dhParts.push(dh(ek.privateKey, bobOpkPub));
    header.opkId = peerBundle.oneTimePreKey.keyId;
  }

  const sharedSecret = deriveKeys(concatBytes(...dhParts), undefined, X3DH_INFO, 32);
  return { sharedSecret, header, bobSpkPub };
}

/** Bob side: consume matching OPK, mirror DH1..DH4, derive identical 32-byte SK. */
export async function respondX3DH(header: X3DHInitHeader): Promise<Uint8Array> {
  const myIdentity = await getIdentity();
  if (!myIdentity) {
    throw new Error('Local identity keys missing.');
  }
  if (header.spkId !== myIdentity.signedPreKeyId) {
    throw new Error(`Unknown SignedPreKey ID: ${header.spkId}`);
  }

  const aliceIkXPub = edPubToX25519(fromBase64(header.ikPub));
  const aliceEkPub = fromBase64(header.ekPub);
  const myIkXPriv = edPrivToX25519(myIdentity.identityKeyPriv);

  const dh1 = dh(myIdentity.signedPreKeyPriv, aliceIkXPub);
  const dh2 = dh(myIkXPriv, aliceEkPub);
  const dh3 = dh(myIdentity.signedPreKeyPriv, aliceEkPub);

  const dhParts = [F_PADDING, dh1, dh2, dh3];

  if (header.opkId !== undefined) {
    const opk = await consumeOneTimePreKey(header.opkId);
    if (!opk) {
      throw new Error(`One-time pre-key ${header.opkId} already used or missing.`);
    }
    dhParts.push(dh(opk.privateKey, aliceEkPub));
  }

  return deriveKeys(concatBytes(...dhParts), undefined, X3DH_INFO, 32);
}