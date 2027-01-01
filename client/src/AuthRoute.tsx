import { useEffect, useState, type FC, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { clearAuth, getToken, saveAuth, type StoredUser } from './utils/authStorage';

export interface IAuthRouteProps {
  children: ReactNode;
}

const AuthRoute: FC<IAuthRouteProps> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const redirectToLogin = () => {
      const target = encodeURIComponent(location.pathname + location.search);
      navigate(`/login?redirect=${target}`, { replace: true });
    };

    const token = getToken();
    if (!token) {
      redirectToLogin();
      return;
    }

    async function verifySession(jwtToken: string) {
      try {
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${jwtToken}` },
        });
        if (!res.ok) {
          throw new Error('Session expired');
        }
        const data = (await res.json()) as { user?: StoredUser };
        if (data.user) {
          saveAuth(jwtToken, data.user);
        }
        if (active) setLoading(false);
      } catch {
        clearAuth();
        if (active) redirectToLogin();
      }
    }

    void verifySession(token);
    return () => {
      active = false;
    };
  }, [navigate, location.pathname, location.search]);

  if (loading) {
    return (
      <div className="min-h-screen w-full bg-zinc-950 flex flex-col items-center justify-center gap-3 text-zinc-400">
        <div className="h-9 w-9 rounded-full border-2 border-zinc-800 border-t-indigo-500 animate-spin" />
        <p className="text-sm font-medium tracking-wide">Checking session...</p>
      </div>
    );
  }

  return <>{children}</>;
};

export default AuthRoute;
