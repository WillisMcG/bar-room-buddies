'use client';

import { useState } from 'react';
import { Trophy } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import type { EventActions } from '@/hooks/useEvent';
import {
  LOSER_POINTS, WINNER_POINTS, correctResult, recordResult, type EventDetail, type EventGame, type SideNumber,
} from '@/lib/venues/events';
import EndEvent from './EndEvent';
import Saving from './Saving';

interface Result {
  winner: SideNumber;
  loserPoints: number;
}

const TEAM_COLORS: Record<SideNumber, string> = { 1: 'text-sky-600 dark:text-sky-400', 2: 'text-orange-600 dark:text-orange-400' };

export default function RoundRobinView({ event, actions }: { event: EventDetail; actions: EventActions }) {
  const [scoring, setScoring] = useState<EventGame | null>(null);
  const [winner, setWinner] = useState<SideNumber | null>(null);
  const { busy, error } = actions;
  const unsaved = actions.unsaved as Record<string, Result>;

  const openGame = (game: EventGame) => {
    actions.clearError();
    setWinner(null);
    setScoring(game);
  };

  const submit = async (loserPoints: number) => {
    if (!scoring || !winner) return;
    if (scoring.status === 'completed') {
      if (await actions.run(() => correctResult(scoring.id, winner, loserPoints))) setScoring(null);
      return;
    }
    actions.save(scoring.id, { winner, loserPoints }, () => recordResult(scoring.id, winner, loserPoints));
    setScoring(null);
  };

  const active = event.status === 'active';
  const games = event.games;
  const waiting = games.filter((g) => g.status === 'scheduled' && !unsaved[g.id]);
  const totals = event.totals!;
  const decider = games.find((g) => g.is_decider);
  const upNext = active ? waiting[0]?.id : undefined;
  const groups = [
    ...Array.from(new Set(games.filter((g) => !g.is_decider).map((g) => g.round))).map((round) => ({
      title: `Round ${round}`,
      games: games.filter((g) => !g.is_decider && g.round === round),
    })),
    { title: 'Playoff', games: decider ? [decider] : [] },
  ].filter((group) => group.games.length > 0);
  // Most points wins. Level on points: most games won, then the playoff.
  const how = decider?.status === 'completed' ? ' the playoff'
    : totals[0].points === totals[1].points ? ' on games won' : '';
  const scoringLoser = scoring && winner ? scoring.sides[winner === 1 ? 1 : 0] : null;

  return (
    <>
      <h1 className="text-xl font-bold text-gray-900 dark:text-white mb-4">Team Round Robin</h1>

      <Card className="mb-4 sticky top-16 z-10" padding="sm">
        <div className="grid grid-cols-2 text-center">
          {totals.map((t) => (
            <div key={t.team}>
              <p className={`text-sm font-semibold ${TEAM_COLORS[t.team]}`}>Team {t.team}</p>
              <p data-testid={`points-${t.team}`} className="text-4xl font-bold tabular-nums text-gray-900 dark:text-white">
                {t.points}
              </p>
              <p className="text-xs text-gray-500">{t.wins} win{t.wins === 1 ? '' : 's'}</p>
            </div>
          ))}
        </div>
        <p className="text-sm text-center mt-2 pt-2 border-t border-gray-100 dark:border-gray-700 text-gray-600 dark:text-gray-300">
          {event.status === 'cancelled' ? 'Discarded. These games do not count.'
            : active ? (decider ? `All level! ${decider.sides[0].name} and ${decider.sides[1].name} play off.` : `${waiting.length} game${waiting.length === 1 ? '' : 's'} left`)
            : event.winner ? (
              <span className="inline-flex items-center gap-1 font-semibold">
                <Trophy className="w-4 h-4 text-yellow-500" /> Team {event.winner} wins{how}
              </span>
            ) : 'Ended level'}
          {event.status === 'completed' && event.ended_early && ' (ended early)'}
        </p>
      </Card>

      {!scoring && error && <p role="alert" className="text-sm text-red-500 text-center mb-4">{error}</p>}

      {groups.map((group) => (
        <section key={group.title} className="mb-6">
          <h2 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">{group.title}</h2>
          <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
            {group.games.map((game) => {
              const pending = unsaved[game.id];
              const canOpen = !pending && (game.status === 'completed' ? game.can_change : active && event.can_score);
              return (
                <button
                  key={game.id}
                  data-testid="game"
                  disabled={!canOpen}
                  onClick={() => openGame(game)}
                  className="w-full p-3 text-left"
                >
                  {(game.id === upNext || pending) && (
                    <span className="block text-xs font-medium mb-1 text-green-600 dark:text-green-500">
                      {pending ? <Saving /> : 'Up next'}
                    </span>
                  )}
                  {game.sides.map((s) => {
                    const won = pending ? pending.winner === s.side : s.won;
                    const points = pending ? (won ? WINNER_POINTS : pending.loserPoints) : s.points;
                    return (
                      <span key={s.side} className="flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2 min-w-0">
                          <span className={`text-xs font-bold ${TEAM_COLORS[s.side]}`} aria-label={`Team ${s.side}`}>{s.side}</span>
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

      <EndEvent event={event} actions={actions} />

      <Modal
        isOpen={!!scoring}
        onClose={() => { setScoring(null); actions.clearError(); }}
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
                  <span className={`block text-xs font-semibold ${TEAM_COLORS[s.side]}`}>Team {s.side}</span>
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
    </>
  );
}
