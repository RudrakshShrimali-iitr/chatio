import 'dotenv/config';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const rawPrivateKey =
  process.env.FIREBASE_PRIVATE_KEY ||
  [
    process.env.FIREBASE_PRIVATE_KEY_1,
    process.env.FIREBASE_PRIVATE_KEY_2,
    process.env.FIREBASE_PRIVATE_KEY_3,
  ]
    .filter(Boolean)
    .join('');

const privateKey = rawPrivateKey.replace(/\\n/g, '\n');
if (!projectId || !clientEmail || !privateKey) {
  throw new Error('Missing Firebase Admin environment variables in .env');
}

const app = getApps().length
  ? getApps()[0]
  : initializeApp({
      credential: cert({ projectId, clientEmail, privateKey }),
    });

export const firebaseAuth = getAuth(app);
