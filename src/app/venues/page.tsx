'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, Plus, Store } from 'lucide-react';
import PageWrapper from '@/components/layout/PageWrapper';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';
import { createVenue, joinVenue, listVenues, type Venue, type VenueKind, type VenueRole } from '@/lib/venues/api';

const KINDS: { value: VenueKind; label: string; hint: string }[] = [
  { value: 'private', label: 'Private', hint: 'A home or shop' },
  { value: 'business', label: 'Business', hint: 'A bar or pool hall' },
];

export default function VenuesPage() {
  const router = useRouter();
  const { profile, isLoading } = useAuth();
  const [venues, setVenues] = useState<{ venue: Venue; role: VenueRole }[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [code, setCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<VenueKind>('private');
  const [createError, setCreateError] = useState('');
  const [busy, setBusy] = useState(false);
  const profileId = profile?.id;

  const load = useCallback(async () => {
    if (!profileId) return;
    setLoadError('');
    try {
      setVenues(await listVenues(profileId));
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, [profileId]);

  useEffect(() => { void load(); }, [load]);

  // Both actions end on the venue's own page
  const openResult = async (action: () => Promise<string>, setError: (message: string) => void) => {
    setBusy(true);
    setError('');
    try {
      router.push(`/venues/${await action()}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const failed = loadError || (!isLoading && !profileId ? 'Could not load your account. Check your connection.' : '');

  return (
    <PageWrapper
      title="My Venues"
      action={
        <Button size="sm" onClick={() => setShowCreate(true)}>
          <Plus className="w-4 h-4 mr-1" /> New Venue
        </Button>
      }
    >
      <Card className="mb-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void openResult(() => joinVenue(code), setJoinError);
          }}
        >
          <div className="flex items-end gap-2">
            <Input
              id="join-code"
              label="Join with a code"
              placeholder="ABCDE FGHJK"
              value={code}
              onChange={(e) => { setCode(e.target.value.toUpperCase()); setJoinError(''); }}
              autoComplete="off"
              autoCapitalize="characters"
              className="font-mono tracking-wider"
            />
            <Button type="submit" disabled={busy || !code.trim()}>Join</Button>
          </div>
          {joinError && <p role="alert" className="mt-2 text-sm text-red-500">{joinError}</p>}
        </form>
      </Card>

      {failed ? (
        <Card className="text-center">
          <p role="alert" className="text-sm text-gray-600 dark:text-gray-300 mb-3">{failed}</p>
          <Button variant="secondary" size="sm" onClick={() => (profileId ? void load() : window.location.reload())}>
            Try Again
          </Button>
        </Card>
      ) : !venues ? (
        <p className="text-sm text-gray-500 text-center py-8">Loading...</p>
      ) : venues.length === 0 ? (
        <div className="text-center py-8">
          <Store className="w-10 h-10 text-gray-400 mx-auto mb-3" />
          <p className="font-medium text-gray-900 dark:text-white">No venues yet</p>
          <p className="text-sm text-gray-500 mt-1">Join one with its code, or create your own.</p>
        </div>
      ) : (
        <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
          {venues.map(({ venue, role }) => (
            <Link key={venue.id} href={`/venues/${venue.id}`} className="flex items-center gap-3 p-4">
              <span
                className="w-9 h-9 shrink-0 rounded-lg flex items-center justify-center text-white text-xs font-bold"
                style={{ backgroundColor: venue.accent_color ?? '#16a34a' }}
              >
                {venue.name.slice(0, 2).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-gray-900 dark:text-white">{venue.name}</span>
                <span className="block text-xs text-gray-500">
                  {venue.closed_at ? 'Closed' : venue.kind === 'business' ? 'Business' : 'Private'}
                </span>
              </span>
              {role !== 'player' && <Badge className="capitalize">{role}</Badge>}
              <ChevronRight className="w-4 h-4 text-gray-400" />
            </Link>
          ))}
        </Card>
      )}

      <Modal isOpen={showCreate} onClose={() => setShowCreate(false)} title="New Venue">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void openResult(() => createVenue(name.trim(), kind), setCreateError);
          }}
        >
          <Input
            id="venue-name"
            label="Name"
            placeholder="The Corner Bar"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            autoFocus
          />
          <fieldset className="mt-4">
            <legend className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Type</legend>
            <div className="grid grid-cols-2 gap-2">
              {KINDS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={kind === option.value}
                  onClick={() => setKind(option.value)}
                  className={`rounded-lg border p-3 text-left ${
                    kind === option.value
                      ? 'border-green-600 ring-1 ring-green-600'
                      : 'border-gray-300 dark:border-gray-600'
                  }`}
                >
                  <span className="block text-sm font-medium text-gray-900 dark:text-white">{option.label}</span>
                  <span className="block text-xs text-gray-500">{option.hint}</span>
                </button>
              ))}
            </div>
          </fieldset>
          {createError && <p role="alert" className="mt-3 text-sm text-red-500">{createError}</p>}
          <Button type="submit" className="w-full mt-4" disabled={busy || !name.trim()}>
            {busy ? 'Creating...' : 'Create Venue'}
          </Button>
        </form>
      </Modal>
    </PageWrapper>
  );
}
