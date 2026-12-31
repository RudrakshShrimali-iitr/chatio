import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getAuth } from 'firebase/auth';
import { useLocation } from 'react-router-dom';
import type { Socket } from 'socket.io-client';
import {
  connectChatSocket,
  ensureKeysUploaded,
  receiveGroupKeyDist,
  receiveGroupMessage,
  sendGroupMessage,
  type GroupKeyDistWire,
  type GroupWireMessage,
} from './services/chatsession';

interface GroupMemberInfo {
  user: { id: number; email: string };
}

interface GroupInfo {
  id: number;
  name: string;
  inviteCode: string;
  members: GroupMemberInfo[];
}

export default function Chatspace() {
  const location = useLocation();
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);
  const [roomName, setRoomName] = useState('');
  const [joinInput, setJoinInput] = useState('');
  const [messageInput, setMessageInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [logs, setLogs] = useState<string[]>([
    '[Ready] Create a room or paste an invite link to start E2EE group chat.',
  ]);

  const socketRef = useRef<Socket | null>(null);
  const myUserIdRef = useRef<number | null>(null);

  const log = (line: string) => setLogs((prev) => [...prev, line]);

  const authHeader = async () => {
    const token = await getAuth().currentUser?.getIdToken();
    return {
      Authorization: `Bearer ${token ?? ''}`,
      'Content-Type': 'application/json',
    };
  };

  const syncGroupCatchUp = async (groupId: number) => {
    try {
      const res = await fetch(`/api/groups/${groupId}/sync`, { headers: await authHeader() });
      if (!res.ok) return;
      const data = (await res.json()) as {
        keyDists: GroupKeyDistWire[];
        messages: GroupWireMessage[];
      };
      for (const kd of data.keyDists) {
        await receiveGroupKeyDist(kd);
      }
      for (const m of data.messages) {
        if (m.senderId === myUserIdRef.current) continue;
        try {
          const text = await receiveGroupMessage(m);
          log(`[Catch-up Group #${groupId} | User #${m.senderId}]: ${text}`);
        } catch {
          // Skip older messages sent before joining or already processed
        }
      }
    } catch (err) {
      log(`[Sync Error] ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const loadGroups = async (selectId?: number) => {
    const res = await fetch('/api/groups', { headers: await authHeader() });
    const data = (await res.json()) as { groups?: GroupInfo[]; myUserId?: number };
    if (res.ok && data.groups) {
      if (data.myUserId) myUserIdRef.current = data.myUserId;
      setGroups(data.groups);
      const targetId = selectId ?? data.groups[0]?.id ?? null;
      if (targetId) {
        setActiveGroupId(targetId);
        socketRef.current?.emit('group:join_room', targetId);
        await syncGroupCatchUp(targetId);
      }
    }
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

        sock.on(
          'group:member_joined',
          (ev: { groupId: number; member: { id: number; email: string } }) => {
            log(`[Room #${ev.groupId}] ${ev.member.email} (#${ev.member.id}) joined!`);
            setGroups((prev) =>
              prev.map((g) => {
                if (g.id !== ev.groupId) return g;
                if (g.members.some((m) => m.user.id === ev.member.id)) return g;
                return { ...g, members: [...g.members, { user: ev.member }] };
              }),
            );
          },
        );

        sock.on('group:key', async (kd: GroupKeyDistWire) => {
          try {
            await receiveGroupKeyDist(kd);
            log(`[E2EE] Received SK_${kd.senderId} for Room #${kd.groupId} via 1:1 X3DH`);
          } catch (err) {
            log(`[Key Error] ${err instanceof Error ? err.message : String(err)}`);
          }
        });

        sock.on('group:message', async (msg: GroupWireMessage) => {
          if (msg.senderId === myUserIdRef.current) return;
         
          try {
            const text = await receiveGroupMessage(msg);
            log(`[Decrypted Room #${msg.groupId} | User #${msg.senderId}]: ${text}`);
          } catch (err) {
            log(`[Decrypt Error] ${err instanceof Error ? err.message : String(err)}`);
          }
        });

        const state = location.state as { joinedGroupId?: number } | null;
        await loadGroups(state?.joinedGroupId);
      } catch (err) {
        if (mounted) log(`[Init Error] ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    void init();
    return () => {
      mounted = false;
      sock?.disconnect();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/groups', {
        method: 'POST',
        headers: await authHeader(),
        body: JSON.stringify({ name: roomName.trim() || 'Encrypted Room' }),
      });
      const data = (await res.json()) as { group?: GroupInfo; error?: string };
      if (!res.ok || !data.group) throw new Error(data.error || 'Create failed');
      setRoomName('');
      setGroups((prev) => [data.group!, ...prev]);
      setActiveGroupId(data.group.id);
      socketRef.current?.emit('group:join_room', data.group.id);
      log(`[Created Room #${data.group.id}] "${data.group.name}"`);
    } catch (err) {
      log(`[Error] ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleJoinCode = async (e: FormEvent) => {
    e.preventDefault();
    const raw = joinInput.trim();
    const code = raw.includes('/join/') ? raw.split('/join/').pop()!.trim() : raw;
    if (!code) return;
    try {
      const res = await fetch('/api/groups/join', {
        method: 'POST',
        headers: await authHeader(),
        body: JSON.stringify({ code }),
      });
      const data = (await res.json()) as { group?: GroupInfo; error?: string };
      if (!res.ok || !data.group) throw new Error(data.error || 'Join failed');
      setJoinInput('');
      await loadGroups(data.group.id);
      log(`[Joined Room #${data.group.id}] "${data.group.name}"`);
    } catch (err) {
      log(`[Error] ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const text = messageInput.trim();
    if (!text) return;
    if (!activeGroup || !socketRef.current || !myUserIdRef.current) {
      log('[Error] Create or join a room first.');
      return;
    }
    setMessageInput('');
    try {
      const memberIds = activeGroup.members.map((m) => m.user.id);
      await sendGroupMessage(
        socketRef.current,
        activeGroup.id,
        myUserIdRef.current,
        memberIds,
        text,
      );
      log(`[You -> Room #${activeGroup.id}]: ${text}`);
    } catch (err) {
      log(`[Send Error] ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const activeGroup = groups.find((g) => g.id === activeGroupId) || null;
  const inviteUrl = activeGroup
    ? `${window.location.origin}/join/${activeGroup.inviteCode}`
    : '';

  return (
    <div className="w-full max-w-4xl space-y-4">
      {/* Create or Join Row */}
      <div className="grid gap-3 sm:grid-cols-2">
        <form onSubmit={handleCreateGroup} className="flex gap-2">
          <input
            type="text"
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
            placeholder="New room name..."
            className="flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 cursor-pointer"
          >
            + Create
          </button>
        </form>

        <form onSubmit={handleJoinCode} className="flex gap-2">
          <input
            type="text"
            value={joinInput}
            onChange={(e) => setJoinInput(e.target.value)}
            placeholder="Paste invite link or code..."
            className="flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 cursor-pointer"
          >
            Join
          </button>
        </form>
      </div>

      {/* Room Switcher Tabs */}
      {groups.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                setActiveGroupId(g.id);
                socketRef.current?.emit('group:join_room', g.id);
                void syncGroupCatchUp(g.id);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
                g.id === activeGroupId
                  ? 'bg-indigo-600 text-white'
                  : 'border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
              }`}
            >
              #{g.id} {g.name} ({g.members.length})
            </button>
          ))}
        </div>
      )}

      {/* Visible Invite Link + Members Banner */}
      {activeGroup && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 min-w-0">
            <div className="text-xs text-zinc-400 truncate">
              Members: {activeGroup.members.map((m) => m.user.email).join(', ')}
            </div>
            <div className="font-mono text-xs text-indigo-300 truncate">{inviteUrl}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(inviteUrl);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="shrink-0 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 py-1.5 text-xs font-semibold text-indigo-300 hover:bg-indigo-500/20 cursor-pointer"
          >
            {copied ? 'Copied!' : 'Copy Invite Link'}
          </button>
        </div>
      )}

      {/* Bare Terminal Box */}
      <div className="h-80 overflow-y-auto rounded-xl border border-zinc-800 bg-black p-4 font-mono text-xs text-emerald-400 space-y-1">
        {logs.map((line, i) => (
          <div key={i} className="whitespace-pre-wrap break-all">
            {line}
          </div>
        ))}
      </div>

      {/* Send Group Message */}
      <form onSubmit={handleSend} className="flex gap-2">
        <input
          type="text"
          value={messageInput}
          onChange={(e) => setMessageInput(e.target.value)}
          placeholder={
            activeGroup
              ? `Send E2EE message to "${activeGroup.name}"...`
              : 'Create or join a room first...'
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