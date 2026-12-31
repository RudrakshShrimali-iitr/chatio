import { useState, type FormEvent } from 'react';

import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  createUserWithEmailAndPassword,
} from 'firebase/auth';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AuthLayout, { GoogleIcon, Spinner } from './components/AuthLayout';
import { syncUserWithBackend } from './utils/authSync';
import { signOut } from 'firebase/auth';


const Signup = () => {
  const auth = getAuth();
  const navigate = useNavigate();

  const [authing, setAuthing] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [searchParams] = useSearchParams();
const redirectTo = searchParams.get('redirect') || '';
  const signUpWithGoogle = async () => {
    setAuthing(true);
    setError('');
    try {
      const response = await signInWithPopup(auth, new GoogleAuthProvider());
      await syncUserWithBackend(response.user);
      navigate(redirectTo || '/');
    } catch (err: unknown) {
       await signOut(auth); 
      console.log(err);
      setError(err instanceof Error ? err.message : 'Google sign-up failed.');
      setAuthing(false);
    }
  };

  const signUpWithEmail = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setAuthing(true);
    setError('');
    try {
      const response = await createUserWithEmailAndPassword(auth, email, password);
      await syncUserWithBackend(response.user);
      await signOut(auth); // Sign out the user after syncing with backend
    navigate(redirectTo ? `/login?redirect=${encodeURIComponent(redirectTo)}` : '/login');
    
    } catch (err: unknown) {
       await signOut(auth); 
      console.log(err);
      setError(err instanceof Error ? err.message : 'Could not create account.');
      setAuthing(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Join Chatio and start messaging in seconds."
      footer={
        <>
          Already have an account?{' '}
          <Link
            to={redirectTo ? `/login?redirect=${encodeURIComponent(redirectTo)}` : '/login'}
            className="font-semibold text-indigo-400 hover:text-indigo-300 transition-colors"
          >
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={signUpWithEmail} className="space-y-5">
        <div>
          <label htmlFor="signup-email" className="block text-sm font-medium text-zinc-300 mb-1.5">
            Email address
          </label>
          <input
            id="signup-email"
            type="email"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-sm text-white placeholder-zinc-500 transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
          />
        </div>

        <div>
          <label
            htmlFor="signup-password"
            className="block text-sm font-medium text-zinc-300 mb-1.5"
          >
            Password
          </label>
          <input
            id="signup-password"
            type="password"
            required
            minLength={6}
            placeholder="At least 6 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-sm text-white placeholder-zinc-500 transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
          />
        </div>

        <div>
          <label
            htmlFor="confirm-password"
            className="block text-sm font-medium text-zinc-300 mb-1.5"
          >
            Confirm password
          </label>
          <input
            id="confirm-password"
            type="password"
            required
            placeholder="Re-enter your password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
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
          {authing ? 'Creating account...' : 'Create account'}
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
        onClick={signUpWithGoogle}
        disabled={authing}
        className="w-full rounded-xl border border-zinc-800 bg-white px-4 py-3 text-sm font-semibold text-zinc-900 transition hover:bg-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-400/40 disabled:cursor-not-allowed disabled:opacity-50 flex items-center justify-center gap-2.5 cursor-pointer"
      >
        <GoogleIcon />
        Continue with Google
      </button>
    </AuthLayout>
  );
};

export default Signup;
