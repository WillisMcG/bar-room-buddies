'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import Button from '@/components/ui/Button';
import { useAuth } from '@/contexts/AuthContext';
import { joinVenue } from '@/lib/venues/api';

/** Where a venue's QR code leads: joins, checks in and opens the venue. Signed-out people sign in first. */
export default function JoinPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const { isLoading, isAuthenticated } = useAuth();
  const [error, setError] = useState('');

  const join = useCallback(async () => {
    setError('');
    try {
      router.replace(`/venues/${await joinVenue(code)}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [code, router]);

  useEffect(() => {
    if (isAuthenticated) void join();
    else if (!isLoading) router.replace(`/login?next=${encodeURIComponent(`/join/${code}`)}`);
  }, [isAuthenticated, isLoading, join, router, code]);

  return (
    <div className="px-4 py-16 text-center">
      {error ? (
        <>
          <p role="alert" className="mb-4 text-gray-900 dark:text-white">{error}</p>
          <div className="flex justify-center gap-2">
            <Button onClick={() => void join()}>Try Again</Button>
            <Link href="/venues"><Button variant="secondary">My Venues</Button></Link>
          </div>
        </>
      ) : (
        <p className="text-sm text-gray-500">Checking in...</p>
      )}
    </div>
  );
}
