import { saveAuth, type StoredUser } from './authStorage';

interface AuthResponse {
  token?: string;
  user?: StoredUser;
  error?: string;
}

export async function signupWithEmail(email: string, password: string): Promise<AuthResponse> {
  const res = await fetch('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  const data = (await res.json().catch(() => ({}))) as AuthResponse;
  if (!res.ok) {
    throw new Error(data.error || 'Failed to create account');
  }

  return data;
}

export async function loginWithEmail(email: string, password: string): Promise<StoredUser> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  const data = (await res.json().catch(() => ({}))) as AuthResponse;
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Invalid email or password');
  }

  saveAuth(data.token, data.user);
  return data.user;
}

