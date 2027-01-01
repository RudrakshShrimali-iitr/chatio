import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getToken } from './utils/authStorage';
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

interface ChatMessage {
  id: string;
  senderId: number;
  senderEmail: string;
  text: string;
  timestamp: Date;
  isMine: boolean;
}

interface JoinRequest {
  id: number;
  requestId?: number;
  groupId: number;
  groupName: string;
  requester: { id: number; email: string };
}

interface JoinPopupState {
  status: 'pending' | 'approved' | 'denied' | 'error';
  groupName?: string;
  message: string;
}

/* ────────── Avatar initials ────────── */
function initials(email: string): string {
  const name = email.split('@')[0] || '?';
  return name.slice(0, 2).toUpperCase();
}

function avatarColor(id: number): string {
  const colors = [
    'from-indigo-400 to-violet-500',
    'from-emerald-400 to-teal-500',
    'from-amber-400 to-orange-500',
    'from-rose-400 to-pink-500',
    'from-cyan-400 to-blue-500',
    'from-fuchsia-400 to-purple-500',
  ];
  return colors[id % colors.length];
}

/* ────────── Component ────────── */
export default function Chatspace() {
  const location = useLocation();
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);
  const [roomName, setRoomName] = useState('');
  const [joinInput, setJoinInput] = useState('');
  const [messageInput, setMessageInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [groupMessages, setGroupMessages] = useState<Record<number, ChatMessage[]>>({});
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [pendingRequests, setPendingRequests] = useState<JoinRequest[]>([]);
  const [decidingId, setDecidingId] = useState<number | null>(null);
  const [decideError, setDecideError] = useState('');
  const [joinPopup, setJoinPopup] = useState<JoinPopupState | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const myUserIdRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const msgIdCounter = useRef(0);
  const groupsRef = useRef(groups);

  useEffect(() => {
    groupsRef.current = groups;
  }, [groups]);

  const authHeader = async () => {
    const token = getToken();
    return {
      Authorization: `Bearer ${token ?? ''}`,
      'Content-Type': 'application/json',
    };
  };

  const addMessage = (groupId: number, msg: ChatMessage) => {
    setGroupMessages((prev) => ({
      ...prev,
      [groupId]: [...(prev[groupId] || []), msg],
    }));
  };

  const fetchPendingRequests = async () => {
    try {
      const res = await fetch('/api/groups/requests', { headers: await authHeader() });
      if (!res.ok) return;
      const data = (await res.json()) as {
        requests: Array<{
          id: number;
          groupId: number;
          group: { id: number; name: string };
          user: { id: number; email: string };
        }>;
      };
      setPendingRequests(
        data.requests.map((r) => ({
          id: r.id,
          groupId: r.groupId,
          groupName: r.group.name,
          requester: { id: r.user.id, email: r.user.email },
        })),
      );
    } catch {
      // silently ignore fetch errors for requests
    }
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
          await receiveGroupMessage(m);
          // catch-up messages are processed silently in background
        } catch {
          // skip undecryptable old messages
        }
      }
    } catch (err) {
      console.debug('[Sync Error]', err);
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

  /* Auto-scroll to bottom when messages change */
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [groupMessages, activeGroupId]);

  /* Initialise socket & load groups */
  useEffect(() => {
    let mounted = true;
    let sock: Socket | null = null;

    async function init() {
      try {
        await ensureKeysUploaded();
        if (!mounted) return;
        console.debug('[E2EE] Keys ready');

        sock = await connectChatSocket();
        if (!mounted) {
          sock.disconnect();
          return;
        }
        socketRef.current = sock;

        sock.on('connect', () => console.debug('[Socket] Connected'));
        sock.on('connect_error', (err) => console.debug('[Socket Error]', err.message));

        // Fetch pending join requests for rooms where user is host
        void fetchPendingRequests();

        sock.on('group:join_request', (ev: JoinRequest) => {
          const reqId = ev.id ?? ev.requestId;
          if (!reqId) return;
          const normalized: JoinRequest = { ...ev, id: reqId };
          setPendingRequests((prev) => {
            if (prev.some((r) => r.id === normalized.id)) return prev;
            return [normalized, ...prev];
          });
        });

        sock.on('group:join_approved', async (ev: { groupId: number; groupName?: string }) => {
          setJoinPopup({
            status: 'approved',
            groupName: ev.groupName,
            message: `Permission accepted! You can now chat in ${ev.groupName ?? 'the room'}.`,
          });
          await loadGroups(ev.groupId);
        });

        sock.on('group:join_denied', (ev: { groupId: number; groupName?: string }) => {
          setJoinPopup({
            status: 'denied',
            groupName: ev.groupName,
            message: `Permission denied. The host declined your request to join ${ev.groupName ?? 'the room'}.`,
          });
        });

        sock.on(
          'group:member_joined',
          (ev: { groupId: number; member: { id: number; email: string } }) => {
            console.debug(`[Room #${ev.groupId}] ${ev.member.email} joined`);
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
            console.debug(`[E2EE] Key received for Room #${kd.groupId}`);
          } catch (err) {
            console.debug('[Key Error]', err);
          }
        });

        sock.on('group:message', async (msg: GroupWireMessage) => {
          if (msg.senderId === myUserIdRef.current) return;
          try {
            const text = await receiveGroupMessage(msg);
            const grp = groupsRef.current.find((g) => g.id === msg.groupId);
            const senderEmail =
              grp?.members.find((m) => m.user.id === msg.senderId)?.user.email ??
              `user-${msg.senderId}`;
            addMessage(msg.groupId, {
              id: `m-${++msgIdCounter.current}`,
              senderId: msg.senderId,
              senderEmail,
              text,
              timestamp: new Date(),
              isMine: false,
            });
          } catch (err) {
            console.debug('[Decrypt Error]', err);
          }
        });

        const state = location.state as {
          joinedGroupId?: number;
          justApproved?: boolean;
          groupName?: string;
        } | null;
        await loadGroups(state?.joinedGroupId);
        if (state?.justApproved) {
          setJoinPopup({
            status: 'approved',
            groupName: state.groupName,
            message: `Permission accepted! You joined ${state.groupName ?? 'the room'}.`,
          });
        }
      } catch (err) {
        if (mounted) console.debug('[Init Error]', err);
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

  /* ── Handlers ── */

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
      if (!sidebarOpen) setSidebarOpen(true);
    } catch (err) {
      console.debug('[Create Error]', err);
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
      const data = (await res.json()) as {
        status?: string;
        group?: GroupInfo;
        error?: string;
        groupName?: string;
      };
      if (data.status === 'approved' && data.group) {
        setJoinInput('');
        setJoinPopup({
          status: 'approved',
          groupName: data.group.name,
          message: `Permission accepted! Opened ${data.group.name}.`,
        });
        await loadGroups(data.group.id);
        return;
      }
      if (data.status === 'pending') {
        setJoinInput('');
        setJoinPopup({
          status: 'pending',
          groupName: data.groupName,
          message: `Waiting for the host of ${data.groupName ?? 'the room'} to accept your request...`,
        });
        return;
      }
      if (data.status === 'denied') {
        setJoinPopup({
          status: 'denied',
          message: data.error || 'Permission denied by host.',
        });
        return;
      }
      throw new Error(data.error || 'Join failed');
    } catch (err) {
      setJoinPopup({
        status: 'error',
        message: err instanceof Error ? err.message : 'Could not join room',
      });
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const text = messageInput.trim();
    if (!text) return;
    const activeGroup = groups.find((g) => g.id === activeGroupId);
    if (!activeGroup || !socketRef.current || !myUserIdRef.current) return;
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
      addMessage(activeGroup.id, {
        id: `m-${++msgIdCounter.current}`,
        senderId: myUserIdRef.current,
        senderEmail: 'You',
        text,
        timestamp: new Date(),
        isMine: true,
      });
    } catch (err) {
      console.debug('[Send Error]', err);
    }
  };

  const handleSwitchRoom = (groupId: number) => {
    setActiveGroupId(groupId);
    socketRef.current?.emit('group:join_room', groupId);
    void syncGroupCatchUp(groupId);
  };

  const handleDecideRequest = async (requestId: number, decision: 'approve' | 'deny') => {
    setDecidingId(requestId);
    setDecideError('');
    try {
      const res = await fetch(`/api/groups/requests/${requestId}/decide`, {
        method: 'POST',
        headers: await authHeader(),
        body: JSON.stringify({ decision }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setDecideError(data.error || 'Failed to submit decision');
        return;
      }
      setPendingRequests((prev) => prev.filter((r) => r.id !== requestId));
    } catch (err) {
      setDecideError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setDecidingId(null);
    }
  };

  const activeGroup = groups.find((g) => g.id === activeGroupId) || null;
  const inviteUrl = activeGroup
    ? `${window.location.origin}/join/${activeGroup.inviteCode}`
    : '';
  const activeMessages = activeGroupId ? groupMessages[activeGroupId] || [] : [];

  /* ── Render ── */
  return (
    <div className="flex h-[calc(100vh-5rem)] w-full max-w-6xl overflow-hidden rounded-2xl border border-[#30333F] bg-[#121318] shadow-[0_25px_70px_rgba(0,0,0,0.55)]">
      {/* ───── Sidebar ───── */}
      <aside
        className={`${
          sidebarOpen ? 'flex' : 'hidden'
        } md:flex flex-col w-72 shrink-0 border-r border-[#30333F] bg-[#1A1C23]`}
      >
        {/* Sidebar header */}
        <div className="flex items-center justify-between border-b border-[#30333F] px-4 py-3.5">
          <span className="text-sm font-semibold tracking-wide text-[#F2F3F7]">Rooms</span>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="md:hidden rounded-lg p-1 text-[#9CA0AE] hover:text-[#F2F3F7] transition cursor-pointer"
            aria-label="Close sidebar"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Create room */}
        <form onSubmit={handleCreateGroup} className="flex gap-1.5 border-b border-[#30333F] px-3 py-2.5">
          <input
            type="text"
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
            placeholder="New room..."
            className="min-w-0 flex-1 rounded-lg border border-[#30333F] bg-[#22252E] px-2.5 py-1.5 text-xs text-[#F2F3F7] placeholder-[#8A8F9E] focus:border-[#818CF8] focus:outline-none"
          />
          <button
            type="submit"
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer shrink-0 ${
              roomName.trim()
                ? 'bg-[#4F46E5] text-white hover:bg-[#4338CA]'
                : 'border border-[#30333F] bg-[#22252E] text-[#B4B8C5] hover:bg-[#2A2C36] hover:text-[#F2F3F7]'
            }`}
          >
            + New
          </button>
        </form>

        {/* Join room */}
        <form onSubmit={handleJoinCode} className="flex gap-1.5 border-b border-[#30333F] px-3 py-2.5">
          <input
            type="text"
            value={joinInput}
            onChange={(e) => setJoinInput(e.target.value)}
            placeholder="Paste invite link or code..."
            className="min-w-0 flex-1 rounded-lg border border-[#30333F] bg-[#22252E] px-2.5 py-1.5 text-xs text-[#F2F3F7] placeholder-[#8A8F9E] focus:border-[#818CF8] focus:outline-none"
          />
          <button
            type="submit"
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer shrink-0 ${
              joinInput.trim()
                ? 'bg-[#4F46E5] text-white hover:bg-[#4338CA]'
                : 'border border-[#30333F] bg-[#22252E] text-[#B4B8C5] hover:bg-[#2A2C36] hover:text-[#F2F3F7]'
            }`}
          >
            Join
          </button>
        </form>

        {/* Room list */}
        <nav className="flex-1 overflow-y-auto p-2 space-y-1 chat-scrollbar">
          {groups.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-[#9CA0AE]">
              No rooms yet — create one above!
            </p>
          )}
          {groups.map((g) => {
            const isActive = g.id === activeGroupId;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => handleSwitchRoom(g.id)}
                className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm transition cursor-pointer ${
                  isActive
                    ? 'bg-[#28264F] text-[#F2F3F7] border border-[#30333F] border-l-[3px] border-l-[#818CF8]'
                    : 'text-[#B4B8C5] hover:bg-[#22252E] hover:text-[#F2F3F7] border border-transparent'
                }`}
              >
                <span
                  className={`shrink-0 flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
                    isActive
                      ? 'bg-[#4F46E5] text-white'
                      : 'bg-[#22252E] text-[#9CA0AE]'
                  }`}
                >
                  {initials(g.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{g.name}</p>
                  <p className="truncate text-xs text-[#9CA0AE]">
                    {g.members.length} {g.members.length === 1 ? 'member' : 'members'}
                  </p>
                </div>
                {g.members.length > 0 && (
                  <span className="shrink-0 flex -space-x-1.5">
                    {g.members.slice(0, 3).map((m) => (
                      <span
                        key={m.user.id}
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[8px] font-bold text-white ring-2 ${
                          isActive ? 'ring-[#28264F]' : 'ring-[#1A1C23]'
                        } bg-gradient-to-br ${avatarColor(m.user.id)}`}
                      >
                        {initials(m.user.email)}
                      </span>
                    ))}
                    {g.members.length > 3 && (
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[8px] font-medium text-[#9CA0AE] bg-[#22252E] ring-2 ${
                          isActive ? 'ring-[#28264F]' : 'ring-[#1A1C23]'
                        }`}
                      >
                        +{g.members.length - 3}
                      </span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* ───── Main Chat Area ───── */}
      <main className="flex flex-1 flex-col min-w-0">
        {/* Chat Header */}
        <header className="flex items-center gap-3 border-b border-[#30333F] bg-[#1A1C23] px-4 py-3">
          {/* Mobile sidebar toggle */}
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="md:hidden rounded-lg p-1.5 text-[#9CA0AE] hover:text-[#F2F3F7] transition cursor-pointer"
            aria-label="Toggle sidebar"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>

          {activeGroup ? (
            <>
              {/* Room info */}
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#28264F] border border-[#30333F] text-xs font-bold text-[#F2F3F7]">
                  {initials(activeGroup.name)}
                </span>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-[#F2F3F7]">
                    {activeGroup.name}
                  </h2>
                  <div className="flex items-center gap-1.5">
                    <span className="flex -space-x-1">
                      {activeGroup.members.slice(0, 4).map((m) => (
                        <span
                          key={m.user.id}
                          className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[8px] font-bold text-white ring-2 ring-[#1A1C23] bg-gradient-to-br ${avatarColor(m.user.id)}`}
                          title={m.user.email}
                        >
                          {initials(m.user.email)}
                        </span>
                      ))}
                      {activeGroup.members.length > 4 && (
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[8px] font-medium text-[#9CA0AE] bg-[#22252E] ring-2 ring-[#1A1C23]">
                          +{activeGroup.members.length - 4}
                        </span>
                      )}
                    </span>
                    <span className="text-xs text-[#9CA0AE]">
                      {activeGroup.members.length} {activeGroup.members.length === 1 ? 'member' : 'members'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center gap-2 shrink-0">
                {/* Private & Encrypted badge */}
                <span className="group relative hidden sm:inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                  <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                  Private &amp; Encrypted
                  <div className="pointer-events-none absolute -top-1 left-1/2 -translate-x-1/2 -translate-y-full opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                    <div className="whitespace-nowrap rounded-lg border border-[#30333F] bg-[#1A1C23] px-3 py-1.5 text-xs text-[#B4B8C5] shadow-xl">
                      Messages stay strictly between members of this room
                    </div>
                  </div>
                </span>

                {/* Copy Invite Link */}
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(inviteUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  className="flex items-center gap-1.5 rounded-lg border border-[#30333F] bg-[#22252E] px-3 py-1.5 text-xs font-semibold text-[#F2F3F7] hover:bg-[#2A2C36] transition cursor-pointer"
                >
                  {copied ? (
                    <>
                      <svg className="h-3.5 w-3.5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                      Copied!
                    </>
                  ) : (
                    <>
                      <svg className="h-3.5 w-3.5 text-[#818CF8]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                      </svg>
                      Copy Invite Link
                    </>
                  )}
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#22252E] border border-[#30333F] text-xs font-bold text-[#9CA0AE]">
                ?
              </span>
              <div>
                <h2 className="text-sm font-semibold text-[#F2F3F7]">No room selected</h2>
                <p className="text-xs text-[#9CA0AE]">Create or join a room to start chatting</p>
              </div>
            </div>
          )}
        </header>

        {/* ───── Chat Feed ───── */}
        <div className="relative flex-1 overflow-y-auto chat-scrollbar bg-[#121318]">
          <div className="relative z-10 flex min-h-full flex-col px-4 py-4">
            {!activeGroup ? (
              /* Empty state — no room selected */
              <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
                <div className="relative flex items-center justify-center">
                  <div className="pointer-events-none absolute h-24 w-24 rounded-full bg-[#4F46E5]/10" />
                  <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-[#1A1C23] border border-[#30333F]">
                    <svg className="h-8 w-8 text-[#9CA0AE]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                    </svg>
                  </div>
                </div>
                <div>
                  <p className="text-base font-semibold text-[#F2F3F7]">Pick a room or start a new one</p>
                  <p className="mt-1 text-sm text-[#B4B8C5]">Your private conversations are waiting.</p>
                </div>
              </div>
            ) : activeMessages.length === 0 ? (
              /* Empty state — room selected but no messages */
              <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
                <div className="relative flex items-center justify-center">
                  <div className="pointer-events-none absolute h-24 w-24 rounded-full bg-[#4F46E5]/10" />
                  <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-[#1A1C23] border border-[#30333F]">
                    <svg className="h-8 w-8 text-[#818CF8]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                  </div>
                </div>
                <div>
                  <p className="text-base font-semibold text-[#F2F3F7]">
                    Welcome to {activeGroup.name}
                  </p>
                  <p className="mt-1 text-sm text-[#B4B8C5]">
                    {activeGroup.members.length > 1
                      ? 'No messages yet. Say hello.'
                      : 'Share the invite link to add people.'}
                  </p>
                </div>
                {activeGroup.members.length <= 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(inviteUrl);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#30333F] bg-[#22252E] px-4 py-2 text-sm font-semibold text-[#F2F3F7] hover:bg-[#2A2C36] transition cursor-pointer"
                  >
                    {copied ? (
                      <>Copied!</>
                    ) : (
                      <>
                        <svg className="h-4 w-4 text-[#818CF8]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                        </svg>
                        Copy Invite Link
                      </>
                    )}
                  </button>
                )}
              </div>
            ) : (
              /* Messages */
              <div className="flex-1 space-y-3">
                {activeMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.isMine ? 'justify-end' : 'justify-start'} items-end gap-2`}
                  >
                    {!msg.isMine && (
                      <span
                        className={`shrink-0 flex h-7 w-7 items-center justify-center rounded-full text-[9px] font-bold text-white bg-gradient-to-br ${avatarColor(msg.senderId)}`}
                        title={msg.senderEmail}
                      >
                        {initials(msg.senderEmail)}
                      </span>
                    )}
                    <div
                      className={`group relative max-w-[75%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                        msg.isMine
                          ? 'rounded-tr-sm bg-[#4F46E5] text-white'
                          : 'rounded-tl-sm bg-[#22252E] text-[#F2F3F7] border border-[#30333F]'
                      }`}
                    >
                      {!msg.isMine && (
                        <p className="mb-0.5 text-[11px] font-medium text-[#818CF8]">
                          {msg.senderEmail}
                        </p>
                      )}
                      <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.text}</p>
                      <div
                        className={`mt-1 flex items-center gap-1 ${
                          msg.isMine ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        <span className={`text-[10px] ${msg.isMine ? 'text-indigo-200' : 'text-[#9CA0AE]'}`}>
                          {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <svg
                          className={`h-3 w-3 ${
                            msg.isMine ? 'text-indigo-200' : 'text-[#9CA0AE]'
                          }`}
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                        </svg>
                      </div>
                    </div>
                    {msg.isMine && (
                      <span className="shrink-0 flex h-7 w-7 items-center justify-center rounded-full bg-[#4F46E5] text-[9px] font-bold text-white">
                        Y
                      </span>
                    )}
                  </div>
                ))}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>
        </div>

        {/* ───── Composer Bar ───── */}
        {activeGroup && (
          <div className="border-t border-[#30333F] bg-[#1A1C23] px-4 py-3">
            <form onSubmit={handleSend} className="flex gap-2">
              <input
                type="text"
                value={messageInput}
                onChange={(e) => setMessageInput(e.target.value)}
                placeholder="Type your message..."
                className="min-w-0 flex-1 rounded-xl border border-[#30333F] bg-[#22252E] px-4 py-2.5 text-sm text-[#F2F3F7] placeholder-[#8A8F9E] transition focus:border-[#818CF8] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/25"
              />
              <button
                type="submit"
                disabled={!messageInput.trim()}
                className={`flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-semibold transition ${
                  messageInput.trim()
                    ? 'bg-[#4F46E5] text-white hover:bg-[#4338CA] cursor-pointer shadow-lg shadow-[#4F46E5]/20'
                    : 'bg-[#2A2C36] text-[#7C8090] cursor-not-allowed'
                }`}
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5m0 0l-7 7m7-7l7 7" />
                </svg>
                Send
              </button>
            </form>
            <p className="mt-2 text-center text-[13px] text-[#9CA0AE]">
              Private by design — only members of this room can read this.
            </p>
          </div>
        )}
      </main>

      {/* ───── Host Approval Modal ───── */}
      {pendingRequests.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center p-4">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setPendingRequests([])}
          />
          {/* Modal card */}
          <div className="relative w-full max-w-md rounded-2xl border border-[#30333F] bg-[#1A1C23] p-6 shadow-2xl">
            <div className="flex items-center gap-2 mb-4">
              <svg className="h-5 w-5 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
              </svg>
              <h3 className="text-sm font-semibold text-[#F2F3F7]">
                {pendingRequests.length === 1
                  ? '1 person wants to join'
                  : `${pendingRequests.length} people want to join`}
              </h3>
            </div>
            {decideError && (
              <p className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {decideError}
              </p>
            )}
            <div className="space-y-3 max-h-64 overflow-y-auto chat-scrollbar">
              {pendingRequests.map((req) => (
                <div
                  key={req.id}
                  className="rounded-xl border border-[#30333F] bg-[#121318] p-3.5"
                >
                  <div className="flex items-center gap-3 mb-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#4F46E5] to-[#7C3AED] text-xs font-bold text-white">
                      {initials(req.requester.email)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[#F2F3F7]">
                        {req.requester.email}
                      </p>
                      <p className="truncate text-xs text-[#9CA0AE]">
                        wants to join <span className="font-medium text-[#B4B8C5]">{req.groupName}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={decidingId === req.id}
                      onClick={() => void handleDecideRequest(req.id, 'approve')}
                      className="flex-1 rounded-lg bg-[#4F46E5] px-3 py-2 text-xs font-semibold text-white hover:bg-[#4338CA] disabled:opacity-50 transition cursor-pointer"
                    >
                      {decidingId === req.id ? 'Processing...' : 'Allow'}
                    </button>
                    <button
                      type="button"
                      disabled={decidingId === req.id}
                      onClick={() => void handleDecideRequest(req.id, 'deny')}
                      className="flex-1 rounded-lg border border-[#30333F] bg-[#22252E] px-3 py-2 text-xs font-semibold text-[#B4B8C5] hover:bg-[#2A2C36] hover:text-[#F2F3F7] disabled:opacity-50 transition cursor-pointer"
                    >
                      Deny
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPendingRequests([])}
              className="mt-3 w-full rounded-lg border border-[#30333F] bg-[#22252E] py-2 text-xs font-medium text-[#9CA0AE] hover:text-[#F2F3F7] transition cursor-pointer"
            >
              Dismiss all
            </button>
          </div>
        </div>
      )}

      {/* ───── Joining User Real-Time Permission Popup ───── */}
      {joinPopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            onClick={() => {
              if (joinPopup.status !== 'pending') setJoinPopup(null);
            }}
          />
          <div className="relative w-full max-w-sm rounded-2xl border border-[#30333F] bg-[#1A1C23] p-6 text-center shadow-2xl">
            <div
              className={`mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border ${
                joinPopup.status === 'approved'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                  : joinPopup.status === 'pending'
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                    : 'border-red-500/30 bg-red-500/10 text-red-400'
              }`}
            >
              {joinPopup.status === 'approved' && (
                <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              )}
              {joinPopup.status === 'pending' && (
                <svg className="h-6 w-6 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4Z" />
                </svg>
              )}
              {(joinPopup.status === 'denied' || joinPopup.status === 'error') && (
                <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              )}
            </div>

            <h3
              className={`text-base font-semibold ${
                joinPopup.status === 'approved'
                  ? 'text-emerald-300'
                  : joinPopup.status === 'pending'
                    ? 'text-amber-300'
                    : 'text-red-300'
              }`}
            >
              {joinPopup.status === 'approved'
                ? 'Permission Accepted'
                : joinPopup.status === 'pending'
                  ? 'Waiting for Host Approval'
                  : joinPopup.status === 'denied'
                    ? 'Permission Denied'
                    : 'Unable to Join'}
            </h3>

            <p className="mt-2 text-sm text-[#B4B8C5]">{joinPopup.message}</p>

            <button
              type="button"
              onClick={() => setJoinPopup(null)}
              className="mt-5 w-full rounded-xl border border-[#30333F] bg-[#22252E] px-4 py-2 text-xs font-semibold text-[#F2F3F7] hover:bg-[#2A2C36] transition cursor-pointer"
            >
              {joinPopup.status === 'pending' ? 'Hide (wait in background)' : 'Close'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}