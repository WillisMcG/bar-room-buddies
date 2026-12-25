'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import AuthCard from '@/components/auth/AuthCard';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { safeNext } from '@/lib/next-path';
import { openResetLink, setPassword } from '@/lib/supabase/password-reset';

const SHORTEST = 6;

/** Where the link in the email leads. */
export default function ResetPasswordPage({ searchParams }: { searchParams: { next?: string } }) {
  const next = safeNext(searchParams.next);
  const [link, setLink] = useState<'checking' | 'good' | 'bad'>('checking');
  const [password, setNewPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const opened = useRef(false);

  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    const { hash, pathname, search } = window.location;
    // The link signs people in, so it does not stay in the address bar
    window.history.replaceState(null, '', pathname + search);
    openResetLink(hash).then((ok) => setLink(ok ? 'good' : 'bad'), () => setLink('bad'));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < SHORTEST) return setError(`Use at least ${SHORTEST} characters.`);
    if (password !== again) return setError('The passwords are not the same.');
    setBusy(true);
    const problem = await setPassword(password);
    if (!problem) return window.location.assign(next);
    setError(problem);
    setBusy(false);
  };

  return (
    <AuthCard title="New password">
      {link === 'checking' && <p>Checking your link...</p>}
      {link === 'bad' && (
        <>
          <p role="alert">This link no longer works. It can be used once, and only for a short time.</p>
          <Link href={`/forgot-password?next=${encodeURIComponent(next)}`} className="block text-center font-medium text-green-600 dark:text-green-500">Get a new link</Link>
        </>
      )}
      {link === 'good' && (
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <Input id="password" label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setNewPassword(e.target.value)} disabled={busy} />
          <Input id="password-again" label="New password again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} disabled={busy} />
          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? 'Saving...' : 'Save Password'}</Button>
        </form>
      )}
    </AuthCard>
  );
}
