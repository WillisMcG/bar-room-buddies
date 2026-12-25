'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Trophy } from 'lucide-react';
import PageWrapper from '@/components/layout/PageWrapper';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { ConnectionError } from '@/lib/venues/api';
import {
  LOSER_POINTS, TEAM_NAMES, WINNER_POINTS, addDecidingGame, correctResult, endEvent, getEvent, recordResult,
  type EventDetail, type EventGame, type GameResult, type Team,
} from '@/lib/venues/round-robin';

const REFRESH_MS = 4000;
const RETRY_MS = 3000;
const TEAM_COLORS: Record<Team, string> = { 1: 'text-sky-600 dark:text-sky-400', 2: 'text-orange-600 dark:text-orange-400' };

export default function RoundRobinPage() {
  const { id, eventId } = useParams<{ id: string; eventId: string }>();
  const router = useRouter();
  const [event, setEvent] = useState<EventDetail | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [scoring, setScoring] = useState<EventGame | null>(null);
  const [winner, setWinner] = useState<Team | null>(null);
  const [ending, setEnding] = useState(false);
  const [decider, setDecider] = useState<Record<Team, string>>({ 1: '', 2: '' });
  /** Results the server has not confirmed yet, by game. */
  const [unsaved, setUnsaved] = useState<Record<string, GameResult>>({});
  const [stalled, setStalled] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const next = await getEvent(eventId);
      // A slow answer must not overwrite a newer one
      if (request !== latest.current) return;
      setEvent(next);
      setStalled(false);
    } catch {
      if (request === latest.current) setStalled(true);
    }
  }, [eventId]);

  // Other people score on their own phones, so keep checking while it is on
  const finished = event === null || (!!event && event.status !== 'active');
  useEffect(() => {
    void load();
    if (finished) return;
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load, finished]);

  const save = useCallback(async (gameId: string, result: GameResult) => {
    try {
      await recordResult(gameId, result);
    } catch (err) {
      if (err instanceof ConnectionError) return; // stays unsaved and is retried
      setError((err as Error).message);
    }
    await load();
    setUnsaved(({ [gameId]: _done, ...rest }) => rest);
  }, [load]);

  const hasUnsaved = Object.keys(unsaved).length > 0;
  useEffect(() => {
    if (!hasUnsaved) return;
    const retry = () => Object.entries(unsaved).forEach(([gameId, result]) => void save(gameId, result));
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const timer = setInterval(retry, RETRY_MS);
    window.addEventListener('online', retry);
    window.addEventListener('beforeunload', warn);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', retry);
      window.removeEventListener('beforeunload', warn);
    };
  }, [hasUnsaved, unsaved, save]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await load();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openGame = (game: EventGame) => {
    setError('');
    setWinner(null);
    setScoring(game);
  };

  const submit = async (loserPoints: number) => {
    if (!scoring || !winner) return;
    const result = { winner, loserPoints };
    if (scoring.status === 'completed') {
      if (await run(() => correctResult(scoring.id, result))) setScoring(null);
      return;
    }
    setUnsaved((current) => ({ ...current, [scoring.id]: result }));
    setScoring(null);
    void save(scoring.id, result);
  };

  const back = (
    <Link href={`/venues/${id}`} className="inline-flex items-center gap-1 text-sm text-gray-500 mt-2 mb-2">
      <ArrowLeft className="w-4 h-4" /> {event?.place_name ?? 'Venue'}
    </Link>
  );

  if (!event) {
    return (
      <PageWrapper>
        {back}
        <p role={stalled ? 'alert' : undefined} className="text-sm text-gray-500 text-center py-12">
          {event === null ? 'This event does not exist, or you are not a member of its venue.'
            : stalled ? 'Could not load this. Trying again...' : 'Loading...'}
        </p>
      </PageWrapper>
    );
  }

  const active = event.status === 'active';
  const games = event.games.filter((g) => g.status !== 'voided');
  const waiting = games.filter((g) => g.status === 'scheduled' && !unsaved[g.id]);
  const tied = active && !hasUnsaved && games.every((g) => g.status === 'completed');
  const upNext = active ? waiting[0]?.id : undefined;
  const groups = [
    ...Array.from(new Set(games.filter((g) => !g.is_decider).map((g) => g.round))).map((round) => ({
      title: `Round ${round}`,
      games: games.filter((g) => !g.is_decider && g.round === round),
    })),
    { title: 'Deciding game', games: games.filter((g) => g.is_decider) },
  ].filter((group) => group.games.length > 0);
  const decidedByGame = games.some((g) => g.is_decider && g.status === 'completed');
  const scoringLoser = scoring && winner ? scoring.sides[winner === 1 ? 1 : 0] : null;

  return (
    <PageWrapper>
      {back}
      <h1 className="text-xl font-bold text-gray-900 dark:text-white mb-4">Team Round Robin</h1>

      <Card className="mb-4 sticky top-16 z-10" padding="sm">
        <div className="grid grid-cols-2 text-center">
          {event.totals.map((t) => (
            <div key={t.team}>
              <p className={`text-sm font-semibold ${TEAM_COLORS[t.team]}`}>{TEAM_NAMES[t.team]}</p>
              <p data-testid={`points-${t.team}`} className="text-4xl font-bold tabular-nums text-gray-900 dark:text-white">
                {t.points}
              </p>
              <p className="text-xs text-gray-500">{t.wins} win{t.wins === 1 ? '' : 's'}</p>
            </div>
          ))}
        </div>
        <p className="text-sm text-center mt-2 pt-2 border-t border-gray-100 dark:border-gray-700 text-gray-600 dark:text-gray-300">
          {event.status === 'cancelled' ? 'Discarded. These games do not count.'
            : active ? (tied ? 'All level! Play one deciding game.' : `${waiting.length} game${waiting.length === 1 ? '' : 's'} left`)
            : event.winner ? (
              <span className="inline-flex items-center gap-1 font-semibold">
                <Trophy className="w-4 h-4 text-yellow-500" /> {TEAM_NAMES[event.winner]} wins
                {decidedByGame && ' the deciding game'}
              </span>
            ) : 'Ended level'}
          {event.status === 'completed' && event.ended_early && ' (ended early)'}
        </p>
      </Card>

      {stalled && !hasUnsaved && (
        <p role="status" className="text-sm text-yellow-600 dark:text-yellow-500 text-center mb-4">Connection lost. Reconnecting...</p>
      )}
      {!scoring && !ending && error && <p role="alert" className="text-sm text-red-500 text-center mb-4">{error}</p>}

      {tied && event.can_score && (
        <Card className="mb-6">
          <p className="text-sm font-medium text-gray-900 dark:text-white mb-3">Who plays the deciding game?</p>
          <div className="grid grid-cols-2 gap-3 mb-3">
            {([1, 2] as Team[]).map((team) => (
              <select
                key={team}
                aria-label={`${TEAM_NAMES[team]} player`}
                value={decider[team]}
                onChange={(e) => setDecider({ ...decider, [team]: e.target.value })}
                className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 px-3 py-2 text-sm"
              >
                <option value="">{TEAM_NAMES[team]}...</option>
                {event.players.filter((p) => p.team === team).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            ))}
          </div>
          <Button
            className="w-full"
            disabled={busy || !decider[1] || !decider[2]}
            onClick={() => void run(() => addDecidingGame(event.id, decider[1], decider[2]))}
          >
            Add Deciding Game
          </Button>
        </Card>
      )}

      {groups.map((group) => (
        <section key={group.title} className="mb-6">
          <h2 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">{group.title}</h2>
          <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
            {group.games.map((game) => {
              const pending = unsaved[game.id];
              const canOpen = !pending && (game.status === 'completed' ? game.can_correct : active && event.can_score);
              return (
                <button
                  key={game.id}
                  data-testid="game"
                  disabled={!canOpen}
                  onClick={() => openGame(game)}
                  className="w-full p-3 text-left"
                >
                  {(game.id === upNext || pending) && (
                    <span className={`block text-xs font-medium mb-1 ${pending ? 'text-yellow-600 dark:text-yellow-500' : 'text-green-600 dark:text-green-500'}`}>
                      {pending ? 'Not saved yet. Trying...' : 'Up next'}
                    </span>
                  )}
                  {game.sides.map((s) => {
                    const won = pending ? pending.winner === s.side : s.won;
                    const points = pending ? (won ? WINNER_POINTS : pending.loserPoints) : s.points;
                    return (
                      <span key={s.side} className="flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2 min-w-0">
                          <span className={`text-xs font-bold ${TEAM_COLORS[s.side]}`} aria-label={TEAM_NAMES[s.side]}>{s.side}</span>
                          <span className={`truncate text-sm text-gray-900 dark:text-white ${won ? 'font-bold' : ''}`}>{s.name}</span>
                        </span>
                        <span className={`text-sm tabular-nums ${won ? 'font-bold text-gray-900 dark:text-white' : 'text-gray-500'}`}>{points}</span>
                      </span>
                    );
                  })}
                </button>
              );
            })}
          </Card>
        </section>
      ))}

      {active && event.can_manage && (
        <Button variant="ghost" className="w-full text-red-500" onClick={() => { setError(''); setEnding(true); }}>
          End Early
        </Button>
      )}

      <Modal
        isOpen={!!scoring}
        onClose={() => { setScoring(null); setError(''); }}
        title={scoring?.status === 'completed' ? 'Fix the score' : 'Who won?'}
      >
        {scoring && (
          <>
            <div className="grid grid-cols-2 gap-3">
              {scoring.sides.map((s) => (
                <button
                  key={s.side}
                  aria-pressed={winner === s.side}
                  onClick={() => setWinner(s.side)}
                  className={`rounded-lg border p-4 text-center ${
                    winner === s.side ? 'border-green-600 ring-2 ring-green-600' : 'border-gray-300 dark:border-gray-600'
                  }`}
                >
                  <span className={`block text-xs font-semibold ${TEAM_COLORS[s.side]}`}>{TEAM_NAMES[s.side]}</span>
                  <span className="block mt-1 font-semibold text-gray-900 dark:text-white break-words">{s.name}</span>
                </button>
              ))}
            </div>
            {scoringLoser && (
              <div className="mt-5">
                <p className="text-sm font-medium text-gray-900 dark:text-white mb-2">Points for {scoringLoser.name}</p>
                <div className="grid grid-cols-3 gap-2">
                  {LOSER_POINTS.map((points) => (
                    <Button key={points} variant="secondary" size="lg" disabled={busy} onClick={() => void submit(points)}>
                      {points}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {error && <p role="alert" className="mt-3 text-sm text-red-500">{error}</p>}
          </>
        )}
      </Modal>

      <Modal isOpen={ending} onClose={() => { setEnding(false); setError(''); }} title="End early?">
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
          Keep the games played so far, and the team ahead wins. Or discard it all if this was started by mistake.
          This cannot be undone.
        </p>
        <div className="space-y-2">
          <Button
            className="w-full"
            disabled={busy || hasUnsaved}
            onClick={async () => { if (await run(() => endEvent(event.id, false))) setEnding(false); }}
          >
            End and Keep Games
          </Button>
          <Button
            variant="danger"
            className="w-full"
            disabled={busy || hasUnsaved}
            onClick={async () => { if (await run(() => endEvent(event.id, true))) router.push(`/venues/${id}`); }}
          >
            Discard Everything
          </Button>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-red-500">{error}</p>}
      </Modal>
    </PageWrapper>
  );
}
