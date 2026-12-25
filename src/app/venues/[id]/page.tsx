'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Check, ChevronRight, Copy, Plus, RefreshCw } from 'lucide-react';
import PageWrapper from '@/components/layout/PageWrapper';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';
import * as api from '@/lib/venues/api';
import { listEvents, type EventSummary } from '@/lib/venues/round-robin';

const ROLES: { value: api.VenueRole; label: string; hint: string }[] = [
  { value: 'player', label: 'Player', hint: 'Plays, scores and adds guests' },
  { value: 'manager', label: 'Manager', hint: 'Also removes players, manages guests and resets the code' },
  { value: 'owner', label: 'Owner', hint: 'Full control, including roles and closing the venue' },
];

type Dialog =
  | { type: 'member'; member: api.VenueMember }
  | { type: 'guest'; guest: api.VenueGuest }
  | { type: 'confirm'; title: string; text: string; button: string; run: () => Promise<unknown>; leaves?: boolean };

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-6">
      <div className="flex items-center justify-between mb-2 min-h-[2rem]">
        <h2 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function VenuePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { profile } = useAuth();
  const [details, setDetails] = useState<api.VenueDetails | null | undefined>(undefined);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [copied, setCopied] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [editedGuestName, setEditedGuestName] = useState('');
  const [venueName, setVenueName] = useState('');

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const [next, nextEvents] = await Promise.all([api.getVenue(id), listEvents(id)]);
      setEvents(nextEvents);
      setDetails(next);
      if (next) setVenueName(next.venue.name);
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  /** Runs a change, then reloads. Returns false and shows why when it fails. */
  const run = async (action: () => Promise<unknown>, leaves = false) => {
    setBusy(true);
    setError('');
    try {
      await action();
      if (leaves) {
        router.push('/venues');
        return true;
      }
      setDialog(null);
      await load();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const open = (next: Dialog) => {
    setError('');
    if (next.type === 'guest') setEditedGuestName(next.guest.name);
    setDialog(next);
  };

  const back = (
    <Link href="/venues" className="inline-flex items-center gap-1 text-sm text-gray-500 mt-2 mb-2">
      <ArrowLeft className="w-4 h-4" /> My Venues
    </Link>
  );

  if (!details) {
    return (
      <PageWrapper>
        {back}
        <div className="text-center py-12">
          {loadError ? (
            <>
              <p role="alert" className="text-sm text-gray-600 dark:text-gray-300 mb-3">{loadError}</p>
              <Button variant="secondary" size="sm" onClick={() => void load()}>Try Again</Button>
            </>
          ) : details === null ? (
            <p className="text-sm text-gray-500">You are not a member of this venue.</p>
          ) : (
            <p className="text-sm text-gray-500">Loading...</p>
          )}
        </div>
      </PageWrapper>
    );
  }

  const { venue, role, code, members, guests } = details;
  const isOwner = role === 'owner';
  const canManage = isOwner || role === 'manager';
  const isOpen = !venue.closed_at;
  const active = members.filter((m) => m.status === 'active');
  const removed = members.filter((m) => m.status === 'removed');
  const nameOf = (profileId: string | null) => active.find((m) => m.profile_id === profileId)?.name;
  const canEdit = (m: api.VenueMember) =>
    m.profile_id !== profile?.id && (isOwner || (role === 'manager' && m.role === 'player'));
  const errorText = error && <p role="alert" className="mt-3 text-sm text-red-500">{error}</p>;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code ?? '');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy. Press and hold the code to copy it.');
    }
  };

  return (
    <PageWrapper>
      {back}
      <div className="flex items-start justify-between gap-3 mb-6">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-gray-900 dark:text-white break-words">{venue.name}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {venue.kind === 'business' ? 'Business' : 'Private'} venue
          </p>
        </div>
        <Badge className="capitalize shrink-0">{role}</Badge>
      </div>

      {!isOpen && (
        <Card padding="sm" className="mb-6">
          <p className="text-sm text-gray-600 dark:text-gray-300">This venue is closed. Nobody new can join.</p>
        </Card>
      )}
      {!dialog && error && <p role="alert" className="mb-4 text-sm text-red-500">{error}</p>}

      {(isOpen || events.length > 0) && (
        <Section title="Games">
          {isOpen && (
            <Button className="w-full mb-3" onClick={() => router.push(`/venues/${id}/round-robin`)}>
              <Plus className="w-4 h-4 mr-1" /> New Team Round Robin
            </Button>
          )}
          {events.length > 0 && (
            <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
              {events.map((e) => (
                <Link key={e.id} href={`/venues/${id}/round-robin/${e.id}`} className="flex items-center gap-3 p-4">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-gray-900 dark:text-white">Team round robin</span>
                    <span className="block text-xs text-gray-500">
                      {new Date(e.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                    </span>
                  </span>
                  {e.status === 'active' && <Badge variant="success">Playing</Badge>}
                  <ChevronRight className="w-4 h-4 text-gray-400" />
                </Link>
              ))}
            </Card>
          )}
        </Section>
      )}

      {code && isOpen && (
        <Section title="Join code">
          <Card>
            <p className="font-mono text-2xl font-bold tracking-widest text-center text-gray-900 dark:text-white" data-testid="join-code">
              {code.slice(0, 5)} {code.slice(5)}
            </p>
            <p className="text-xs text-gray-500 text-center mt-1 mb-4">Anyone with this code can join right away.</p>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => void copyCode()}>
                {copied ? <Check className="w-4 h-4 mr-1" /> : <Copy className="w-4 h-4 mr-1" />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => open({
                  type: 'confirm',
                  title: 'Reset the code?',
                  text: 'The old code stops working. People who already joined stay members.',
                  button: 'Reset Code',
                  run: () => api.resetVenueCode(id),
                })}
              >
                <RefreshCw className="w-4 h-4 mr-1" /> Reset
              </Button>
            </div>
          </Card>
        </Section>
      )}

      <Section title={`Members (${active.length})`}>
        <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
          {active.map((m) => {
            const row = (
              <>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900 dark:text-white">
                  {m.name}
                  {m.profile_id === profile?.id && <span className="font-normal text-gray-500"> (you)</span>}
                </span>
                {m.role !== 'player' && <Badge className="capitalize">{m.role}</Badge>}
              </>
            );
            return canEdit(m) ? (
              <button
                key={m.profile_id}
                onClick={() => open({ type: 'member', member: m })}
                className="w-full flex items-center gap-3 p-4 text-left"
              >
                {row}
                <ChevronRight className="w-4 h-4 text-gray-400" />
              </button>
            ) : (
              <div key={m.profile_id} className="flex items-center gap-3 p-4">{row}</div>
            );
          })}
        </Card>
      </Section>

      {removed.length > 0 && (
        <Section title="Removed">
          <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
            {removed.map((m) => (
              <div key={m.profile_id} className="flex items-center gap-3 p-4">
                <span className="min-w-0 flex-1 truncate text-sm text-gray-600 dark:text-gray-300">{m.name}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void run(() => api.allowMember(id, m.profile_id))}
                >
                  Allow Back
                </Button>
              </div>
            ))}
          </Card>
          <p className="text-xs text-gray-500 mt-2">Allowing someone back lets them join again with the code.</p>
        </Section>
      )}

      <Section title={`Guests (${guests.length})`}>
        <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
          {isOpen && (
            <form
              className="flex gap-2 p-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await run(() => api.addGuest(id, guestName.trim()))) setGuestName('');
              }}
            >
              <Input
                aria-label="Guest name"
                placeholder="Name, no account needed"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                maxLength={60}
              />
              <Button type="submit" aria-label="Add guest" disabled={busy || !guestName.trim()}>
                <Plus className="w-4 h-4" />
              </Button>
            </form>
          )}
          {guests.length === 0 && <p className="p-4 text-sm text-gray-500">No guests yet.</p>}
          {guests.map((g) => {
            const linked = g.linked_profile_id && (nameOf(g.linked_profile_id) ?? 'a former member');
            const row = (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-gray-900 dark:text-white">{g.name}</span>
                {linked && <span className="block truncate text-xs text-gray-500">Linked to {linked}</span>}
              </span>
            );
            return canManage ? (
              <button key={g.id} onClick={() => open({ type: 'guest', guest: g })} className="w-full flex items-center gap-3 p-4 text-left">
                {row}
                <ChevronRight className="w-4 h-4 text-gray-400" />
              </button>
            ) : (
              <div key={g.id} className="flex items-center p-4">{row}</div>
            );
          })}
        </Card>
      </Section>

      {isOwner && isOpen && (
        <Section title="Venue settings">
          <Card>
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => api.updateVenue(id, { name: venueName.trim() }));
              }}
            >
              <Input id="edit-name" label="Name" value={venueName} onChange={(e) => setVenueName(e.target.value)} maxLength={80} />
              <Button type="submit" variant="secondary" disabled={busy || !venueName.trim() || venueName.trim() === venue.name}>
                Save
              </Button>
            </form>
            <label className="flex items-center justify-between gap-4 mt-5">
              <span>
                <span className="block text-sm font-medium text-gray-900 dark:text-white">Public leaderboard</span>
                <span className="block text-xs text-gray-500">
                  {venue.leaderboard_visibility === 'public'
                    ? 'Anyone can see it. Private players stay hidden.'
                    : 'Only members can see it.'}
                </span>
              </span>
              <input
                type="checkbox"
                className="w-5 h-5 accent-green-600"
                checked={venue.leaderboard_visibility === 'public'}
                disabled={busy}
                onChange={(e) => void run(() =>
                  api.updateVenue(id, { leaderboard_visibility: e.target.checked ? 'public' : 'members' }))}
              />
            </label>
          </Card>
        </Section>
      )}

      <div className="space-y-2">
        <Button
          variant="ghost"
          className="w-full text-red-500"
          onClick={() => open({
            type: 'confirm',
            title: `Leave ${venue.name}?`,
            text: 'You can join again later with the code. You would come back as a player.',
            button: 'Leave Venue',
            run: () => api.removeMember(id, profile!.id),
            leaves: true,
          })}
        >
          Leave Venue
        </Button>
        {isOwner && isOpen && (
          <Button
            variant="ghost"
            className="w-full text-red-500"
            onClick={() => open({
              type: 'confirm',
              title: `Close ${venue.name}?`,
              text: 'Nobody new can join and no guests can be added. Members can still see it. There is no button to reopen it.',
              button: 'Close Venue',
              run: () => api.closeVenue(id),
            })}
          >
            Close Venue
          </Button>
        )}
      </div>

      <Modal
        isOpen={!!dialog}
        onClose={() => { setDialog(null); setError(''); }}
        title={dialog?.type === 'member' ? dialog.member.name : dialog?.type === 'guest' ? 'Guest' : dialog?.title}
      >
        {dialog?.type === 'member' && (
          <>
            {isOwner && (
              <div className="space-y-2 mb-4">
                {ROLES.map((option) => (
                  <button
                    key={option.value}
                    disabled={busy || dialog.member.role === option.value}
                    aria-pressed={dialog.member.role === option.value}
                    onClick={() => void run(() => api.setMemberRole(id, dialog.member.profile_id, option.value))}
                    className={`w-full rounded-lg border p-3 text-left ${
                      dialog.member.role === option.value
                        ? 'border-green-600 ring-1 ring-green-600'
                        : 'border-gray-300 dark:border-gray-600'
                    }`}
                  >
                    <span className="block text-sm font-medium text-gray-900 dark:text-white">{option.label}</span>
                    <span className="block text-xs text-gray-500">{option.hint}</span>
                  </button>
                ))}
              </div>
            )}
            <p className="text-xs text-gray-500 mb-2">
              Removed people cannot rejoin until an owner or manager allows it.
            </p>
            <Button
              variant="danger"
              className="w-full"
              disabled={busy}
              onClick={() => void run(() => api.removeMember(id, dialog.member.profile_id))}
            >
              Remove From Venue
            </Button>
          </>
        )}

        {dialog?.type === 'guest' && (
          <>
            <form
              className="flex items-end gap-2 mb-4"
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => api.renameGuest(dialog.guest.id, editedGuestName.trim()));
              }}
            >
              <Input id="guest-name" label="Name" value={editedGuestName} onChange={(e) => setEditedGuestName(e.target.value)} maxLength={60} />
              <Button type="submit" variant="secondary" disabled={busy || !editedGuestName.trim() || editedGuestName.trim() === dialog.guest.name}>
                Save
              </Button>
            </form>
            <label htmlFor="guest-link" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Linked account
            </label>
            <select
              id="guest-link"
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 px-3 py-2 text-sm"
              value={dialog.guest.linked_profile_id ?? ''}
              disabled={busy}
              onChange={(e) => void run(() => api.linkGuest(dialog.guest.id, e.target.value || null))}
            >
              <option value="">Not linked</option>
              {dialog.guest.linked_profile_id && !nameOf(dialog.guest.linked_profile_id) && (
                <option value={dialog.guest.linked_profile_id}>A former member</option>
              )}
              {active.map((m) => <option key={m.profile_id} value={m.profile_id}>{m.name}</option>)}
            </select>
            <p className="text-xs text-gray-500 mt-1 mb-4">Links this guest&apos;s games to the member&apos;s account.</p>
            <Button variant="danger" className="w-full" disabled={busy} onClick={() => void run(() => api.deleteGuest(dialog.guest.id))}>
              Delete Guest
            </Button>
          </>
        )}

        {dialog?.type === 'confirm' && (
          <>
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">{dialog.text}</p>
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setDialog(null)}>Cancel</Button>
              <Button variant="danger" className="flex-1" disabled={busy} onClick={() => void run(dialog.run, dialog.leaves)}>
                {dialog.button}
              </Button>
            </div>
          </>
        )}
        {errorText}
      </Modal>
    </PageWrapper>
  );
}
