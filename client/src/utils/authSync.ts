import type { User } from 'firebase/auth';

export async function syncUserWithBackend(user: User) {
  const idToken = await user.getIdToken();

  const res = await fetch('/api/auth/signup', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Failed to sync user with backend');
  }

  return res.json();
}

export async function syncUserWithBackend2(user: User) {
  const idToken = await user.getIdToken();

  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Failed to sync user with backend');
  }

  return res.json();
}