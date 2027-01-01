import { useNavigate } from 'react-router-dom';
import Chatspace from './Chatspace';
import ChatioLogo from './components/ChatioLogo';
import { clearAuth, getStoredUser } from './utils/authStorage';

function App() {
  const navigate = useNavigate();
  const user = getStoredUser();

  const handleSignOut = () => {
    clearAuth();
    navigate('/login');
  };

  return (
    <div
      className="min-h-screen text-zinc-100 flex flex-col relative overflow-x-hidden"
      style={{
        backgroundColor: '#5865BC',
        backgroundImage: [
          'radial-gradient(circle at 80% 28%, rgba(208, 216, 255, 0.95) 0%, rgba(160, 172, 249, 0.58) 30%, rgba(160, 172, 249, 0) 62%)',
          'radial-gradient(circle at 18% 72%, rgba(86, 102, 206, 0.85) 0%, rgba(86, 102, 206, 0) 56%)',
          'linear-gradient(135deg, #3C4688 0%, #5865BC 42%, #6B79DD 68%, #4B5598 100%)',
        ].join(', '),
      }}
    >
      {/* Top Navbar — sits directly on the full-page opaque blue backdrop */}
      <header className="relative z-20 border-b border-white/15 bg-[#121318]/25 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <ChatioLogo />

          <div className="flex items-center gap-4">
            {user?.email && (
              <span className="hidden sm:inline-flex items-center gap-2 rounded-full border border-[#30333F] bg-[#1A1C23]/90 px-3 py-1 text-xs text-[#F2F3F7]">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                {user.email}
              </span>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-lg border border-[#30333F] bg-[#1A1C23]/90 px-3.5 py-1.5 text-xs font-semibold text-[#F2F3F7] transition hover:bg-[#22252E] cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Body — dark floating Chatspace card over the opaque blue studio backdrop */}
      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 items-start justify-center px-4 py-5">
        <Chatspace />
      </main>
    </div>
  );
}

export default App;