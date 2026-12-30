import { useEffect, useState, type FC, type ReactNode } from 'react';
import { getAuth, onAuthStateChanged } from 'firebase/auth';
import { useNavigate } from 'react-router-dom';

export interface IAuthRouteProps {
  children: ReactNode;
}

const AuthRoute: FC<IAuthRouteProps> = ({ children }) => {
  const auth = getAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        setLoading(false);
      } else {
        setLoading(false);
        navigate('/login');
      }
    });
    return () => unsubscribe();
  }, [auth, navigate]);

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
