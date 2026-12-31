  import { useState, type FormEvent } from 'react';
  import {
    getAuth,
    GoogleAuthProvider,
    signInWithPopup,
    signInWithEmailAndPassword,
  signOut
  } from 'firebase/auth';
  import { Link, useNavigate } from 'react-router-dom';
  import AuthLayout, { GoogleIcon, Spinner } from './components/AuthLayout';
  import { syncUserWithBackend2 } from './utils/authSync';
import    { useSearchParams } from 'react-router-dom';
  const Login = () => {
    const auth = getAuth();
    const navigate = useNavigate();

    const [authing, setAuthing] = useState(false);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [searchParams] = useSearchParams();
const redirectTo = searchParams.get('redirect') || '/';
    const signInWithGoogle = async () => {
      setAuthing(true);
      setError('');
      try {
        const response = await signInWithPopup(auth, new GoogleAuthProvider());
      await syncUserWithBackend2(response.user);
      
        navigate(redirectTo);
      } catch (err: unknown) {
         await signOut(auth); 
        console.log(err);
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
        setAuthing(false);
      }
    };

    const signInWithEmail = async (e: FormEvent) => {
      e.preventDefault();
      setAuthing(true);
      setError('');
      try {
        const response = await signInWithEmailAndPassword(auth, email, password);
      await syncUserWithBackend2(response.user);
        navigate(redirectTo);
      } catch (err: unknown) {
         await signOut(auth); 
        console.log(err);
        setError(err instanceof Error ? err.message : 'Invalid email or password.');
        setAuthing(false);
      }
    };

    return (
      <AuthLayout
        title="Welcome back"
        subtitle="Sign in to continue to your Chatio workspace."
        footer={
          <>
            Don&apos;t have an account?{' '}
            <Link
            to={redirectTo !== '/' ? `/signup?redirect=${encodeURIComponent(redirectTo)}` : '/signup'}
              className="font-semibold text-indigo-400 hover:text-indigo-300 transition-colors"
            >
              Sign up
            </Link>
          </>
        }
      >
        <form onSubmit={signInWithEmail} className="space-y-5">
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-zinc-300 mb-1.5">
              Email address
            </label>
            <input
              id="email"
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-sm text-white placeholder-zinc-500 transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-zinc-300 mb-1.5">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-sm text-white placeholder-zinc-500 transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={authing}
            className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            {authing && <Spinner />}
            {authing ? 'Signing in...' : 'Sign in with Email'}
          </button>
        </form>

        <div className="relative my-6 flex items-center">
          <div className="grow border-t border-zinc-800" />
          <span className="mx-3 shrink-0 text-xs font-medium uppercase tracking-wider text-zinc-500">
            or
          </span>
          <div className="grow border-t border-zinc-800" />
        </div>

        <button
          type="button"
          onClick={signInWithGoogle}
          disabled={authing}
          className="w-full rounded-xl border border-zinc-800 bg-white px-4 py-3 text-sm font-semibold text-zinc-900 transition hover:bg-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-400/40 disabled:cursor-not-allowed disabled:opacity-50 flex items-center justify-center gap-2.5 cursor-pointer"
        >
          <GoogleIcon />
          Continue with Google
        </button>
      </AuthLayout>
    );
  };

  export default Login;
