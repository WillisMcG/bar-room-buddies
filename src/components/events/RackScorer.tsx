'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Trophy, Undo2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Section from '@/components/ui/Section';
import type { EventActions } from '@/hooks/useEvent';
import { secondFinal } from '@/lib/venues/bracket';
import FinalScoreDialog from './FinalScoreDialog';
import Saving from './Saving';
import TeamPlayers from './TeamPlayers';
import {
  formatLabel, hasFinalScore, recordRack, undoRack, type EventDetail, type EventGame, type FinalScore, type SideNumber,
} from '@/lib/venues/events';

/** Scores one match: tap whoever won the rack. */
export default function RackScorer({ event, game, actions }: { event: EventDetail; game: EventGame; actions: EventActions }) {
  const pending = actions.unsaved[game.id] as SideNumber | undefined;
  const canPlay = event.status === 'active' && game.status === 'scheduled' && event.can_score && !pending;
  const winner = game.sides.find((s) => s.won);
  const racks = game.racks.length;
  const scored = hasFinalScore(event);
  const unit = event.sport === 'cards' ? 'game' : 'rack';
  /** Who won, while their score is being typed. */
  const [won, setWon] = useState<SideNumber | null>(null);
  const save = (side: SideNumber, score?: FinalScore) => {
    setWon(null);
    actions.save(game.id, side, () => recordRack(game.id, racks + 1, side, score));
  };
  const next = secondFinal(event.games, game);

  return (
    <>
      <p className="text-sm text-gray-500 dark:text-gray-400 text-center mb-3">
        {event.game} · {formatLabel(event.format, event.target)}
      </p>
      <div className="grid grid-cols-2 gap-3 mb-3">
        {game.sides.map((s) => (
          <button
            key={s.side}
            data-testid={`side-${s.side}`}
            disabled={!canPlay}
            onClick={() => (scored ? setWon(s.side) : save(s.side))}
            className={`rounded-xl border-2 p-4 min-h-[11rem] flex flex-col items-center justify-center text-center bg-white dark:bg-gray-800 ${
              s.won ? 'border-green-600' : 'border-gray-200 dark:border-gray-700'
            } ${canPlay ? 'active:bg-green-50 dark:active:bg-green-900/30' : ''}`}
          >
            <span className="font-semibold text-gray-900 dark:text-white break-words max-w-full">{s.name}</span>
            <TeamPlayers event={event} entry={s.entry} className="max-w-full" />
            <span data-testid={`score-${s.side}`} className="text-6xl font-bold tabular-nums text-gray-900 dark:text-white my-2">
              {s.score + (pending === s.side && !scored ? 1 : 0)}
            </span>
            <span className="inline-flex items-center gap-1 h-5 text-sm font-semibold text-green-700 dark:text-green-400">
              {s.won && <><Trophy className="w-4 h-4" /> Winner</>}
            </span>
          </button>
        ))}
      </div>
      <p role="status" className="text-sm text-center mb-4 min-h-[1.25rem]">
        {pending ? <Saving />
          : canPlay ? <span className="text-gray-500">Tap whoever won {event.format === 'single' ? 'the game' : `${unit} ${racks + 1}`}</span>
            : winner ? <span className="font-semibold text-gray-900 dark:text-white">{winner.name} wins</span> : null}
      </p>
      {next && (
        <p className="text-sm text-center text-gray-600 dark:text-gray-300 mb-4">
          Both have lost once now.{' '}
          <Link href={`/venues/${event.place_id}/events/${event.id}/${next.id}`} className="font-semibold text-green-700 dark:text-green-400">Go to the second final</Link>
        </p>
      )}
      {actions.error && <p role="alert" className="text-sm text-red-500 text-center mb-4">{actions.error}</p>}

      {racks > 0 && game.can_change && !event.ended_early && !pending && (
        <Button variant="secondary" className="w-full mb-6" disabled={actions.busy} onClick={() => void actions.run(() => undoRack(game.id, racks))}>
          <Undo2 className="w-4 h-4 mr-1" /> Undo Last {event.format === 'single' || unit === 'game' ? 'Game' : 'Rack'}
        </Button>
      )}
      {racks > 0 && event.format !== 'single' && (
        <Section title={unit === 'game' ? 'Games' : 'Racks'}>
          <Card padding="sm" className="space-y-2">
            {game.sides.map((s) => (
              <div key={s.side}>
                <p className="truncate text-xs text-gray-500 mb-1">{s.name}</p>
                <div className="flex flex-wrap gap-1 min-h-[1.5rem]">
                  {game.racks.map((side, i) => side === s.side && (
                    <span key={i} className="min-w-[1.5rem] h-6 px-1 rounded bg-green-600 text-white text-xs font-semibold flex items-center justify-center tabular-nums">
                      {i + 1}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </Card>
        </Section>
      )}
      <FinalScoreDialog
        winner={won && game.sides[won - 1].name}
        loser={(won && game.sides[2 - won].name) ?? ''}
        playTo={event.play_to}
        onClose={() => setWon(null)}
        onSave={(score) => save(won!, score)}
      />
    </>
  );
}
