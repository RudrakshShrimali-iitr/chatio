import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { bytesToUtf8, randomBytes, utf8ToBytes } from '@noble/ciphers/utils.js';
import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';

export interface KeyPair {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}

export interface EncryptedPayload {
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

// --- 1. Keypair Generators & Ed25519 -> X25519 Conversion ---

/** Generate an X25519 keypair for Diffie-Hellman (SPK, OPKs, ratchet keys). */
export function generateDhKeyPair(): KeyPair {
  const privateKey = x25519.utils.randomSecretKey();
  const publicKey = x25519.getPublicKey(privateKey);
  return { publicKey, privateKey };
}

/** Generate an Ed25519 Identity Keypair (signs Pre-Keys, converts to X25519 for X3DH). */
export function generateIdentityKeyPair(): KeyPair {
  const privateKey = ed25519.utils.randomSecretKey();
  const publicKey = ed25519.getPublicKey(privateKey);
  return { publicKey, privateKey };
}

/** Convert an Ed25519 private key to an X25519 private key for X3DH DH steps. */
export function edPrivToX25519(edPriv: Uint8Array): Uint8Array {
  return ed25519.utils.toMontgomerySecret(edPriv);
}

/** Convert an Ed25519 public key to an X25519 public key for X3DH DH steps. */
export function edPubToX25519(edPub: Uint8Array): Uint8Array {
  return ed25519.utils.toMontgomery(edPub);
}

// --- 2. Diffie-Hellman Key Agreement (X25519) ---

export function dh(myPrivateKey: Uint8Array, theirPublicKey: Uint8Array): Uint8Array {
  return x25519.getSharedSecret(myPrivateKey, theirPublicKey);
}

// --- 3. Digital Signatures (Ed25519) ---

export function sign(myEdPrivateKey: Uint8Array, message: Uint8Array): Uint8Array {
  return ed25519.sign(message, myEdPrivateKey);
}

export function verify(
  theirEdPublicKey: Uint8Array,
  message: Uint8Array,
  signature: Uint8Array,
): boolean {
  return ed25519.verify(signature, message, theirEdPublicKey);
}

// --- 4. Key Derivation (HKDF-SHA256) ---

export function deriveKeys(
  inputKeyMaterial: Uint8Array,
  salt: Uint8Array | undefined,
  info: string,
  lengthBytes: number,
): Uint8Array {
  return hkdf(sha256, inputKeyMaterial, salt, utf8ToBytes(info), lengthBytes);
}

// --- 5. Authenticated Encryption (XChaCha20-Poly1305 + AAD) ---

export function encryptMessage(
  key32: Uint8Array,
  plaintext: string,
  associatedData?: Uint8Array,
): EncryptedPayload {
  const nonce = randomBytes(24);
  const cipher = xchacha20poly1305(key32, nonce, associatedData);
  const ciphertext = cipher.encrypt(utf8ToBytes(plaintext));
  return { nonce, ciphertext };
}

export function decryptMessage(
  key32: Uint8Array,
  nonce: Uint8Array,
  ciphertext: Uint8Array,
  associatedData?: Uint8Array,
): string {
  const cipher = xchacha20poly1305(key32, nonce, associatedData);
  const plainBytes = cipher.decrypt(ciphertext);
  return bytesToUtf8(plainBytes);
}

// --- 6. Byte / Base64 Utilities ---

export function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

export function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export { utf8ToBytes, bytesToUtf8 };
