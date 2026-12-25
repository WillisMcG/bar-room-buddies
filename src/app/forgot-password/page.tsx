'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import AuthCard from '@/components/auth/AuthCard';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { safeNext } from '@/lib/next-path';
import { sendResetLink } from '@/lib/supabase/password-reset';

export default function ForgotPasswordPage({ searchParams }: { searchParams: { next?: string } }) {
  const next = safeNext(searchParams.next);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const problem = await sendResetLink(email.trim(), next);
    setError(problem ?? '');
    setSent(!problem);
    setBusy(false);
  };

  return (
    <AuthCard title="Forgot password">
      {sent ? (
        <p role="status">If {email.trim()} has an account, a link to choose a new password is on its way. Check your junk folder too.</p>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <p className="text-sm">We&apos;ll email you a link to choose a new one. It also changes your Pool League Manager password, because both use the same account.</p>
          <Input id="email" label="Email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} />
          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? 'Sending...' : 'Email Me a Link'}</Button>
        </form>
      )}
      <Link href={`/login?next=${encodeURIComponent(next)}`} className="block text-center text-sm font-medium text-green-600 dark:text-green-500">Back to sign in</Link>
    </AuthCard>
  );
}
