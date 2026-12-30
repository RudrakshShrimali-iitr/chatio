import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getAuth } from 'firebase/auth';
import type { Socket } from 'socket.io-client';
import {
  connectChatSocket,
  ensureKeysUploaded,
  receiveEncryptedMessage,
  sendEncryptedMessage,
  type EncryptedWireMessage,
} from './services/chatsession';

interface ActiveChat {
  peerId: number;
  convId: number;
}
export default function Chatspace() {
  const [logs, setLogs] = useState<string[]>([
    'Commands: /users | /chat <id> | /clear | <message>',
  ]);
  const [input, setInput] = useState('');
  const [activeChat, setActiveChat] = useState<ActiveChat | null>(null);
  const socketRef = useRef<Socket | null>(null);

  const log = (line: string) => {
    setLogs((prev) => [...prev, line]);
  };

  useEffect(() => {
    let mounted = true;
    let sock: Socket | null = null;

    async function init() {
      try {
        await ensureKeysUploaded();
        if (!mounted) return;
        log('[E2EE] Identity + Pre-Keys ready & uploaded');

        sock = await connectChatSocket();
        if (!mounted) {
          sock.disconnect();
          return;
        }
        socketRef.current = sock;

        sock.on('connect', () => log('[Socket] Connected'));
        sock.on('connect_error', (err) => log(`[Socket Error] ${err.message}`));

        sock.on('message:new', async (msg: EncryptedWireMessage) => {
          log(
            `[Encrypted from #${msg.senderId}] n=${msg.ratchetHeader.n} cipher=${msg.ciphertext.slice(0, 20)}...`,
          );
          try {
            const plaintext = await receiveEncryptedMessage(msg);
            log(`[Decrypted #${msg.senderId}]: ${plaintext}`);
          } catch (err) {
            log(`[Decrypt Error] ${err instanceof Error ? err.message : String(err)}`);
          }
        });
      } catch (err) {
        if (mounted) {
          log(`[Init Error] ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    void init();

    return () => {
      mounted = false;
      sock?.disconnect();
      socketRef.current = null;
    };
  }, []);

  const authHeader = async () => {
    const token = await getAuth().currentUser?.getIdToken();
    return {
      Authorization: `Bearer ${token ?? ''}`,
      'Content-Type': 'application/json',
    };
  };

  const handleCommand = async (e: FormEvent) => {
    e.preventDefault();
    const raw = input.trim();
    if (!raw) return;
    setInput('');

    try {
      if (raw === '/clear') {
        setLogs([]);
        return;
      }

      if (raw === '/users') {
        const res = await fetch('/api/chats/users', { headers: await authHeader() });
        const data = (await res.json()) as {
          users?: Array<{ id: number; email: string }>;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Failed to fetch users');
        if (!data.users?.length) {
          log('[Users] No other registered E2EE users yet.');
        } else {
          data.users.forEach((u) => log(`[User #${u.id}] ${u.email}`));
        }
        return;
      }

      if (raw.startsWith('/chat ')) {
        const peerId = Number(raw.slice(6).trim());
        if (!Number.isInteger(peerId) || peerId <= 0) {
          log('[Error] Usage: /chat <userId>');
          return;
        }
        const res = await fetch('/api/chats', {
          method: 'POST',
          headers: await authHeader(),
          body: JSON.stringify({ peerUserId: peerId }),
        });
        const data = (await res.json()) as {
          conversation?: { id: number };
          error?: string;
        };
        if (!res.ok || !data.conversation) {
          throw new Error(data.error || 'Failed to open chat');
        }
        setActiveChat({ peerId, convId: data.conversation.id });
        log(`[Chat] Active -> peer=#${peerId}, conv=#${data.conversation.id}`);
        return;
      }

      if (!activeChat || !socketRef.current) {
        log('[Error] Run /users then /chat <id> first.');
        return;
      }

      await sendEncryptedMessage(
        socketRef.current,
        activeChat.peerId,
        activeChat.convId,
        raw,
      );
      log(`[You -> #${activeChat.peerId}]: ${raw}`);
    } catch (err) {
      log(`[Error] ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="w-full max-w-3xl space-y-3">
      <div className="h-96 overflow-y-auto rounded-xl border border-zinc-800 bg-black p-4 font-mono text-xs text-emerald-400 space-y-1">
        {logs.map((line, i) => (
          <div key={i} className="whitespace-pre-wrap break-all">
            {line}
          </div>
        ))}
      </div>

      <form onSubmit={handleCommand} className="flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            activeChat
              ? `Message #${activeChat.peerId} (or /users, /chat <id>)...`
              : '/users | /chat <id>'
          }
          className="flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 font-mono text-sm text-white placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="submit"
          className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 cursor-pointer"
        >
          Send
        </button>
      </form>
    </div>
  );
}