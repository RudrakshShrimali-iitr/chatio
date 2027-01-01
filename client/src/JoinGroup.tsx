import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Socket } from 'socket.io-client';
import { connectChatSocket, ensureKeysUploaded } from './services/chatsession';
import { getToken } from './utils/authStorage';

export default function JoinGroup() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [step, setStep] = useState<'joining' | 'pending' | 'approved' | 'denied' | 'error'>('joining');
  const [groupName, setGroupName] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const joinedRef = useRef(false);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (!code || joinedRef.current) return;
    joinedRef.current = true;

    async function join() {
      try {
        await ensureKeysUploaded();

        // Connect socket BEFORE POST /api/groups/join so we never miss a fast host decision
        try {
          const sock = await connectChatSocket();
          socketRef.current = sock;

          sock.on('group:join_approved', (ev: { groupId: number; groupName?: string }) => {
            setStep('approved');
            setGroupName(ev.groupName || 'the room');
            setTimeout(() => {
              navigate('/', {
                replace: true,
                state: {
                  joinedGroupId: ev.groupId,
                  justApproved: true,
                  groupName: ev.groupName,
                },
              });
            }, 900);
          });

          sock.on('group:join_denied', (ev: { groupId: number; groupName?: string }) => {
            setStep('denied');
            setErrorMsg(
              `The host declined your request to join ${ev.groupName || 'this room'}.`,
            );
            sock.disconnect();
          });
        } catch {
          // Socket fallback: still proceed with HTTP join request
        }

        const token = getToken();
        const res = await fetch('/api/groups/join', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token ?? ''}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ code }),
        });
        const data = (await res.json()) as {
          status?: string;
          group?: { id: number; name?: string };
          requestId?: number;
          groupName?: string;
          error?: string;
        };

        if (data.status === 'approved' && data.group) {
          setStep('approved');
          setTimeout(() => {
            navigate('/', { replace: true, state: { joinedGroupId: data.group!.id } });
          }, 400);
          return;
        }

        if (data.status === 'denied') {
          setStep('denied');
          setErrorMsg(data.error || 'Access declined by host');
          return;
        }

        if (data.status === 'pending') {
          setStep('pending');
          setGroupName(data.groupName || 'the room');
          return;
        }

        // Fallback: unexpected response
        throw new Error(data.error || 'Could not join room');
      } catch (err) {
        setStep('error');
        setErrorMsg(err instanceof Error ? err.message : 'Failed to join room');
      }
    }

    void join();

    return () => {
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [code, navigate]);

  return (
    <div className="min-h-screen bg-[#0C0D12] text-zinc-200 flex items-center justify-center p-6 relative overflow-hidden">
      {/* Quiet indigo radial glow at top centre (900x500px, #4F46E5 at 18% -> transparent) */}
      <div
        className="pointer-events-none fixed left-1/2 top-0 -translate-x-1/2 h-[500px] w-[900px]"
        style={{
          background:
            'radial-gradient(ellipse 50% 50% at 50% 25%, rgba(79, 70, 229, 0.18) 0%, rgba(79, 70, 229, 0) 100%)',
        }}
      />

      {/* Frosted glass card */}
      <div className="relative w-full max-w-sm rounded-2xl border border-[#30333F] bg-[#14161D] p-8 text-center shadow-2xl">
        {/* Speech-bubble + keyhole watermark */}
        <div className="pointer-events-none select-none absolute inset-0 overflow-hidden rounded-2xl opacity-[0.08]">
          <svg
            className="h-full w-full"
            viewBox="0 0 200 200"
            preserveAspectRatio="xMidYMid meet"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="jgw" x1="55" y1="55" x2="145" y2="145" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#4F46E5" />
                <stop offset="100%" stopColor="#7C3AED" />
              </linearGradient>
            </defs>
            <path
              d="M78 55H122C137 55 150 67 150 82V100C150 115 137 127 122 127H83L60 145C57 147 53 144.5 54 141L58 125C53 118.5 50 109.5 50 100V82C50 67 62 55 78 55Z"
              fill="url(#jgw)"
              fillOpacity="0.25"
              stroke="url(#jgw)"
              strokeWidth="1.5"
            />
            <circle cx="100" cy="85" r="9.5" fill="#14161D" />
            <rect x="94" y="91" width="12" height="18" rx="4" fill="#14161D" />
          </svg>
        </div>

        <div className="relative z-10">
          {/* Joining / Pending spinner */}
          {(step === 'joining' || step === 'pending') && (
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-indigo-500/20 bg-indigo-500/5">
              <svg className="h-8 w-8 text-indigo-400 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4Z" />
              </svg>
            </div>
          )}

          {/* Approved check */}
          {step === 'approved' && (
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-500/20 bg-emerald-500/5">
              <svg className="h-8 w-8 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
          )}

          {/* Denied / Error icon */}
          {(step === 'denied' || step === 'error') && (
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-red-500/20 bg-red-500/10">
              <svg className="h-8 w-8 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
              </svg>
            </div>
          )}

          {/* Messages */}
          {step === 'joining' && (
            <div className="space-y-3">
              <p className="text-base font-semibold text-zinc-100">Securing your spot &amp; opening private room...</p>
              <div className="flex items-center justify-center gap-1.5">
                <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-500" style={{ animationDelay: '0ms' }} />
                <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-500" style={{ animationDelay: '150ms' }} />
                <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-500" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          )}

          {step === 'pending' && (
            <div className="space-y-3">
              <p className="text-base font-semibold text-zinc-100">Waiting for host approval...</p>
              <p className="text-sm text-zinc-400">
                The host of <span className="font-medium text-zinc-200">{groupName}</span> has been notified. You&apos;ll be let in once they approve.
              </p>
              <div className="flex items-center justify-center gap-1.5">
                <span className="h-2 w-2 animate-bounce rounded-full bg-amber-500" style={{ animationDelay: '0ms' }} />
                <span className="h-2 w-2 animate-bounce rounded-full bg-amber-500" style={{ animationDelay: '150ms' }} />
                <span className="h-2 w-2 animate-bounce rounded-full bg-amber-500" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          )}

          {step === 'approved' && (
            <div className="space-y-2">
              <p className="text-base font-semibold text-emerald-300">You&apos;re in! Opening room...</p>
            </div>
          )}

          {step === 'denied' && (
            <div className="space-y-4">
              <p className="text-base font-semibold text-red-300">Access declined by host</p>
              <p className="text-sm text-zinc-400">{errorMsg}</p>
              <button
                type="button"
                onClick={() => navigate('/', { replace: true })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-700 transition cursor-pointer"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                </svg>
                Back to home
              </button>
            </div>
          )}

          {step === 'error' && (
            <div className="space-y-4">
              <p className="text-base font-semibold text-red-300">Couldn&apos;t join this room</p>
              <p className="text-sm text-zinc-400">{errorMsg}</p>
              <button
                type="button"
                onClick={() => navigate('/', { replace: true })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-700 transition cursor-pointer"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                </svg>
                Back to home
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}