import { useEffect, useState } from 'react';
import { getAuth } from 'firebase/auth';
import { useNavigate, useParams } from 'react-router-dom';
import { ensureKeysUploaded } from './services/chatsession';
import { useRef } from 'react';
export default function JoinGroup() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState('Joining encrypted room...');
  const joinedRef = useRef(false);

  useEffect(() => {
    if (!code || joinedRef.current) return;
    joinedRef.current = true;

    async function join() {
      try {
        await ensureKeysUploaded();
        const token = await getAuth().currentUser?.getIdToken();
        const res = await fetch('/api/groups/join', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token ?? ''}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ code }),
        });
        const data = (await res.json()) as { group?: { id: number }; error?: string };
        if (!res.ok || !data.group) {
          throw new Error(data.error || 'Could not join group');
        }
        navigate('/', { replace: true, state: { joinedGroupId: data.group.id } });
      } catch (err) {
        setStatus(err instanceof Error ? err.message : 'Failed to join room');
      }
    }

    void join();
  }, [code, navigate]);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-200 flex items-center justify-center p-6 font-mono text-sm">
      {status}
    </div>
  );
}