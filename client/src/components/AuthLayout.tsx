import { type FC, type ReactNode } from 'react';
import ChatioLogo from './ChatioLogo';

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}

export const Spinner = () => (
  <svg
    className="h-4 w-4 animate-spin"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <circle
      className="opacity-25"
      cx="12"
      cy="12"
      r="10"
      stroke="currentColor"
      strokeWidth="4"
    />
    <path
      className="opacity-75"
      fill="currentColor"
      d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4Z"
    />
  </svg>
);

const LogoWatermark = () => (
  <svg
    className="pointer-events-none select-none absolute inset-0 h-full w-full opacity-[0.08]"
    viewBox="0 0 400 400"
    preserveAspectRatio="xMidYMid meet"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="indigoGrad" x1="110" y1="110" x2="290" y2="290" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#4F46E5" />
        <stop offset="100%" stopColor="#7C3AED" />
      </linearGradient>
    </defs>
    <path
      d="M155 110H245C275.376 110 300 134.624 300 165V200C300 230.376 275.376 255 245 255H166L120 290C114 294.5 106 289.2 108 282L116 250C106 237 100 219.5 100 200V165C100 134.624 124.624 110 155 110Z"
      fill="url(#indigoGrad)"
      fillOpacity="0.25"
      stroke="url(#indigoGrad)"
      strokeWidth="2"
    />
    <circle cx="200" cy="170" r="19" fill="#0C0D12" />
    <rect x="188" y="182" width="24" height="36" rx="8" fill="#0C0D12" />
  </svg>
);

const AuthLayout: FC<AuthLayoutProps> = ({ title, subtitle, children, footer }) => {
  return (
    <div className="min-h-screen w-full bg-[#0C0D12] text-zinc-100 flex relative overflow-hidden">
      <div
        className="pointer-events-none fixed left-1/2 top-0 -translate-x-1/2 h-[500px] w-[900px]"
        style={{
          background:
            'radial-gradient(ellipse 50% 50% at 50% 25%, rgba(79, 70, 229, 0.18) 0%, rgba(79, 70, 229, 0) 100%)',
        }}
      />
      {/* Left Showcase Panel (Desktop) */}
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden bg-[#11131A]/70 border-r border-[#30333F]/70 flex-col justify-between p-12">
        {/* Logo watermark behind content */}
        <LogoWatermark />

        {/* Brand */}
        <div className="relative z-10">
          <ChatioLogo />
        </div>

        {/* Center showcase */}
        <div className="relative z-10 my-auto max-w-md space-y-8">
          <div className="space-y-4">
            <h2 className="text-4xl font-bold tracking-tight text-white leading-tight">
              Your conversations belong only to you.
            </h2>
            <p className="text-base text-zinc-400 leading-relaxed">
              Every message is locked before it ever leaves your screen, so only the people in your room can read it — not hackers, not third parties, not even us.
            </p>
          </div>

          {/* Preview chat card */}
          <div className="rounded-2xl border border-white/10 bg-zinc-900/70 backdrop-blur-xl p-5 space-y-3 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="h-8 w-8 rounded-full bg-gradient-to-br from-indigo-400 to-violet-500 flex items-center justify-center text-xs font-semibold text-white shrink-0 shadow-sm">
                AL
              </div>
              <div className="rounded-2xl rounded-tl-sm bg-zinc-800/80 px-4 py-2.5 text-sm text-zinc-200 max-w-[80%] shadow-sm backdrop-blur-sm">
                Hey, just sent you the updated designs! Only you can see this. 🔒
              </div>
            </div>
            <div className="flex items-start justify-end gap-3">
              <div className="rounded-2xl rounded-tr-sm bg-indigo-600 px-4 py-2.5 text-sm text-white shadow-sm max-w-[80%]">
                Got them! This feels so much better than email. 🚀
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <svg className="h-3.5 w-3.5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
              <span className="text-xs text-emerald-400/80 font-medium">End-to-End Private</span>
            </div>
          </div>

          {/* Trust badges */}
          <div className="flex flex-wrap gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/5 px-3 py-1.5 text-xs font-medium text-emerald-300">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
              End-to-End Private
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/20 bg-indigo-500/5 px-3 py-1.5 text-xs font-medium text-indigo-300">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
              </svg>
              Invite-Only Rooms
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-600/30 bg-zinc-800/40 px-3 py-1.5 text-xs font-medium text-zinc-300">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
              </svg>
              Zero Tracking
            </span>
          </div>
        </div>

        <p className="relative z-10 text-xs text-zinc-500">
          Private by design — powered by end-to-end encryption.
        </p>
      </div>

      {/* Right Form Panel */}
      <div className="w-full lg:w-1/2 flex flex-col justify-center px-6 py-12 sm:px-12">
        <div className="w-full max-w-md mx-auto">
          {/* Mobile Brand Header */}
          <div className="mb-8 lg:hidden">
            <ChatioLogo />
          </div>

          <div className="mb-8">
            <h1 className="text-3xl font-bold tracking-tight text-white">{title}</h1>
            <p className="mt-2 text-sm text-zinc-400">{subtitle}</p>
          </div>

          {children}

          <div className="mt-8 text-center text-sm text-zinc-400">{footer}</div>
        </div>
      </div>
    </div>
  );
};

export default AuthLayout;