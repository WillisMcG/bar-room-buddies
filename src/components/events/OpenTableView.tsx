'use client';

import { useCallback, useState } from 'react';
import { Undo2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Section from '@/components/ui/Section';
import LoadState from '@/components/ui/LoadState';
import { useAuth } from '@/contexts/AuthContext';
import type { EventActions } from '@/hooks/useEvent';
import { useLoad } from '@/hooks/useLoad';
import { generateTeamName } from '@/lib/team-names';
import { getVenue, peopleIn } from '@/lib/venues/api';
import {
  hasFinalScore, joinLine, joinTable, leaveTable, listPairNames, pairKey, recordTableGame, resumeEvent, rotationLabel, setTable, teamSize, undoTableGame,
  type EventDetail, type FinalScore,
} from '@/lib/venues/events';
import { pairsOf, tableRecords } from '@/lib/venues/open-table';
import EndEvent from './EndEvent';
import EventTables, { CardTableCount } from './EventTables';
import FinalScoreDialog from './FinalScoreDialog';
import PlayerPicker from './PlayerPicker';
import RenamePair from './RenamePair';
import Saving from './Saving';
import TeamPlayers from './TeamPlayers';

interface AddToTableProps {
  event: EventDetail;
  actions: EventActions;
  /** Set when this person joins a table for teams and only needs partners. */
  joining?: string;
  onDone: () => void;
}

function AddToTable({ event, actions, joining, onDone }: AddToTableProps) {
  const { data, error, reload } = useLoad(useCallback(async () => {
    const [details, pairNames] = await Promise.all([getVenue(event.place_id), listPairNames(event.place_id)]);
    return details && { details, pairNames };
  }, [event.place_id]));
  const [picked, setPicked] = useState<string[]>([]);
  const [newName, setNewName] = useState(() => generateTeamName(event.sport));
  if (!data) return <LoadState error={error} retry={() => void reload()} />;

  const here = [...event.state!.table, ...event.state!.queue];
  const playing = new Set(event.entries.filter((e) => here.includes(e.entry)).flatMap((e) => e.players.map((p) => p.person)));
  const people = peopleIn(data.details).filter((p) => !playing.has(p.id) && p.id !== joining);
  const teamOf = teamSize(event.mode);
  const size = joining ? teamOf - 1 : teamOf;
  const chosen = picked.flatMap((id) => people.find((p) => p.id === id) ?? []);
  const pair = [...(joining ? [joining] : []), ...chosen.map((p) => p.id)];
  // A team keeps the name it already has at this venue
  const savedName = data.pairNames.get(pairKey(pair));
  const teamName = event.mode === 'singles' ? undefined : newName.trim();
  return (
    <>
      <div className="max-h-[50vh] overflow-y-auto mb-4">
        <PlayerPicker placeId={event.place_id} people={people} picked={picked} onChange={(next) => setPicked(next.slice(-size))} reload={reload} />
      </div>
      {event.mode !== 'singles' && pair.length === teamOf && (
        <div className="mb-4">
          {savedName
            ? <p className="text-sm text-gray-600 dark:text-gray-300">Team name: <span className="font-medium text-gray-900 dark:text-white">{savedName}</span></p>
            : <Input id="team-name" label="Team name" maxLength={60} value={newName} onChange={(e) => setNewName(e.target.value)} />}
        </div>
      )}
      <Button
        className="w-full"
        disabled={actions.busy || chosen.length !== size}
        onClick={async () => { if (await actions.run(() => (joining ? joinLine(event.id, chosen, teamName) : joinTable(event.id, chosen, teamName)))) onDone(); }}
      >
        {chosen.length < size ? (joining ? (size === 1 ? 'Pick your partner' : 'Pick your two partners') : size === 1 ? 'Pick a player' : size === 2 ? 'Pick two partners' : 'Pick three partners') : joining ? 'Join the Line' : 'Add to the Line'}
      </Button>
      {actions.error && <p role="alert" className="mt-3 text-sm text-red-500">{actions.error}</p>}
    </>
  );
}

export default function OpenTableView({ event, actions }: { event: EventDetail; actions: EventActions }) {
  const [dialog, setDialog] = useState<'add' | 'join' | 'pick' | null>(null);
  const [next, setNext] = useState<number[]>([]);
  /** Which table to change who plays on. */
  const [changing, setChanging] = useState(0);
  const { profile } = useAuth();
  const state = event.state!;
  const inLine = event.entries.some((e) =>
    [...state.table, ...state.queue].includes(e.entry) && e.players.some((p) => p.person === profile?.id));
  const active = event.status === 'active';
  const canPlay = active && event.can_score;
  const tables = pairsOf(event);
  const several = tables.length > 1;
  /** Who won at a table, until it is saved. */
  const pendingAt = (table: number) => actions.unsaved[`table-${table}`] as number | undefined;
  const pending = tables.some((_, i) => pendingAt(i) !== undefined);
  const played = event.games;
  const last = played[played.length - 1];
  const nameOf = (entry: number) => event.entries.find((e) => e.entry === entry)?.name ?? 'Former player';
  const scores = tableRecords(event);
  const winsOf = (entry: number) => scores.find((s) => s.entry === entry)?.wins ?? 0;
  const pointsOf = (entry: number) => scores.find((s) => s.entry === entry)?.points ?? 0;
  const scored = hasFinalScore(event);
  const twoTeams = state.rotation === 'two_teams';
  const team = teamSize(event.mode) === 3 ? 'Team' : teamSize(event.mode) === 2 ? 'Pair' : 'Player';
  /** Who won, while their score is being typed. */
  const [won, setWon] = useState<number | null>(null);
  const tableOf = (entry: number) => tables.findIndex((t) => t.sides.includes(entry));
  const otherSide = (entry: number) => tables[tableOf(entry)]?.sides.find((e) => e !== entry) ?? entry;
  const save = (entry: number, score?: FinalScore) => {
    setWon(null);
    actions.save(`table-${tableOf(entry)}`, entry, () => recordTableGame(event.id, played.length + 1, entry, otherSide(entry), score));
  };
  const close = () => { setDialog(null); actions.clearError(); };
  const show = (which: 'add' | 'join' | 'pick') => { actions.clearError(); setNext([]); setDialog(which); };

  return (
    <>
      <h1 className="text-xl font-bold text-gray-900 dark:text-white">{twoTeams ? 'Two Teams' : event.sport === 'cards' ? rotationLabel(state.rotation) : 'Open Table'}</h1>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
        {event.game}{event.sport === 'cards' && ` · ${teamSize(event.mode) * 2} handed`}{twoTeams ? tables[0].name && ` · ${tables[0].name}` : event.sport !== 'cards' && ` · ${rotationLabel(state.rotation)}`}
      </p>

      {active ? (
        <>
          {event.sport === 'cards' && !twoTeams && (
            <CardTableCount event={event} actions={actions} max={tables.length + Math.floor(state.queue.length / 2)} />
          )}
          {tables.map((table, t) => {
            const saving = pendingAt(t);
            return (
              <section key={t} data-testid="table" aria-label={table.name ?? undefined} className="mb-4">
                {several && (
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold text-green-700 dark:text-green-400">{table.name}</h2>
                    {canPlay && <Button size="sm" variant="ghost" disabled={pending} onClick={() => { setChanging(t); show('pick'); }}>Change Who Plays</Button>}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3 mb-2">
                  {table.sides.map((entry, i) => (
                    <button
                      key={i}
                      data-testid={`side-${2 * t + i + 1}`}
                      disabled={!canPlay || saving !== undefined}
                      onClick={() => (scored ? setWon(entry) : save(entry))}
                      className={`rounded-xl border-2 p-4 min-h-[8rem] flex flex-col items-center justify-center text-center bg-white dark:bg-gray-800 active:bg-green-50 dark:active:bg-green-900/30 ${
                        saving === entry ? 'border-green-600' : 'border-gray-200 dark:border-gray-700'
                      }`}
                    >
                      <span className="font-semibold text-gray-900 dark:text-white break-words max-w-full">{nameOf(entry)}</span>
                      <TeamPlayers event={event} entry={entry} className="max-w-full" />
                      {twoTeams && (
                        <span data-testid={`total-${i + 1}`} className="text-5xl font-bold tabular-nums text-gray-900 dark:text-white mt-2">{pointsOf(entry)}</span>
                      )}
                      <span className="text-xs text-gray-500 mt-1">{winsOf(entry)} win{winsOf(entry) === 1 ? '' : 's'} tonight</span>
                    </button>
                  ))}
                </div>
                <p role="status" className="text-sm text-center">
                  {saving !== undefined ? <Saving />
                    : canPlay ? <span className="text-gray-500">Tap whoever won</span> : <span className="text-gray-500">On the table now</span>}
                </p>
              </section>
            );
          })}
        </>
      ) : (
        <Card className="text-center mb-4">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {event.status === 'cancelled' ? 'Discarded. These games do not count.' : 'This table has ended.'}
          </p>
          {event.status === 'completed' && event.can_manage && (
            <Button variant="secondary" className="mt-3" disabled={actions.busy} onClick={() => void actions.run(() => resumeEvent(event.id))}>
              Resume Table
            </Button>
          )}
        </Card>
      )}
      {!dialog && actions.error && <p role="alert" className="text-sm text-red-500 text-center mb-4">{actions.error}</p>}

      {canPlay && (
        <div className="mb-6">
          <div className={`grid gap-3 ${twoTeams || several ? '' : 'grid-cols-2'}`}>
            <Button variant="secondary" disabled={!last || actions.busy || pending} onClick={() => void actions.run(() => undoTableGame(event.id, last.position!))}>
              <Undo2 className="w-4 h-4 mr-1" /> Undo Last
            </Button>
            {!twoTeams && !several && <Button variant="secondary" disabled={pending} onClick={() => { setChanging(0); show('pick'); }}>Change Who Plays</Button>}
          </div>
          {several && last && (
            <p className="mt-1 text-center text-xs text-gray-500">Last: {last.sides.find((side) => side.won)?.name} beat {last.sides.find((side) => !side.won)?.name}</p>
          )}
        </div>
      )}

      {active && !twoTeams && (
        <Section title="In line" action={canPlay && <Button size="sm" variant="secondary" onClick={() => show('add')}>Add {team}</Button>}>
          <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700" data-testid="queue">
            {state.queue.length === 0 && <p className="p-4 text-sm text-gray-500">Nobody waiting.</p>}
            {state.queue.map((entry, i) => (
              <div key={entry} className="flex items-center gap-3 px-4 py-2 min-h-[3rem]">
                <span className="text-sm tabular-nums text-gray-500 w-5">{i + 1}</span>
                <span className="min-w-0 flex-1 text-sm font-medium text-gray-900 dark:text-white">
                  <span className="block truncate">{nameOf(entry)}</span>
                  <TeamPlayers event={event} entry={entry} />
                </span>
                {canPlay && (
                  <button aria-label={`Remove ${nameOf(entry)}`} disabled={actions.busy} className="p-2 text-gray-400" onClick={() => void actions.run(() => leaveTable(event.id, entry))}>
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </Card>
          {profile && !inLine && (
            <Button
              size="lg"
              className="w-full mt-3"
              disabled={actions.busy || pending}
              onClick={() => (event.mode === 'singles' ? void actions.run(() => joinLine(event.id)) : show('join'))}
            >
              Join the Line
            </Button>
          )}
        </Section>
      )}

      <Section title="Scores">
        <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700" data-testid="scores">
          {scores.map((s) => (
            <div key={s.entry} className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="min-w-0 text-sm font-medium text-gray-900 dark:text-white">
                <span className="block truncate">{s.name}</span>
                <TeamPlayers event={event} entry={s.entry} />
              </span>
              <span className="text-sm tabular-nums text-gray-600 dark:text-gray-300 shrink-0">{s.wins}–{s.losses}{scored && ` · ${s.points} points`}</span>
            </div>
          ))}
        </Card>
      </Section>

      {played.length > 0 && (
        <Section title={`Games (${played.length})`}>
          <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
            {[...played].reverse().map((g) => {
              const winner = g.sides.find((s) => s.won);
              const loser = g.sides.find((s) => !s.won);
              return (
                <p key={g.id} className="px-4 py-2 text-sm text-gray-600 dark:text-gray-300">
                  <span className="text-gray-400 tabular-nums mr-2">{g.position}</span>
                  <span className="font-medium text-gray-900 dark:text-white">{winner?.name}</span> beat {loser?.name}{scored && ` ${winner?.score} to ${loser?.score}`}
                </p>
              );
            })}
          </Card>
        </Section>
      )}

      {event.sport !== 'cards' && <EventTables event={event} actions={actions} />}
      <RenamePair event={event} actions={actions} />
      <EndEvent event={event} actions={actions} />

      <Modal isOpen={dialog === 'add'} onClose={close} title={`Add a ${team.toLowerCase()}`}>
        <AddToTable event={event} actions={actions} onDone={close} />
      </Modal>
      <Modal isOpen={dialog === 'join'} onClose={close} title={team === 'Team' ? 'Who are your partners?' : 'Who is your partner?'}>
        <AddToTable event={event} actions={actions} joining={profile?.id} onDone={close} />
      </Modal>
      <FinalScoreDialog
        winner={won === null ? null : nameOf(won)}
        loser={won === null ? '' : nameOf(otherSide(won))}
        playTo={event.play_to}
        onClose={() => setWon(null)}
        onSave={(score) => save(won!, score)}
      />
      <Modal isOpen={dialog === 'pick'} onClose={close} title={several ? `Who plays now on ${tables[changing]?.name}?` : 'Who plays now?'}>
        <div className="grid grid-cols-2 gap-2 mb-4 max-h-[50vh] overflow-y-auto">
          {[...(tables[changing]?.sides ?? []), ...state.queue].map((entry) => (
            <button
              key={entry}
              aria-pressed={next.includes(entry)}
              onClick={() => setNext(next.includes(entry) ? next.filter((e) => e !== entry) : [...next, entry].slice(-2))}
              className={`rounded-lg border p-3 text-sm text-gray-900 dark:text-white break-words ${
                next.includes(entry) ? 'border-green-600 ring-1 ring-green-600' : 'border-gray-300 dark:border-gray-600'
              }`}
            >
              {nameOf(entry)}
              <TeamPlayers event={event} entry={entry} />
            </button>
          ))}
        </div>
        <Button
          className="w-full"
          disabled={actions.busy || next.length !== 2}
          onClick={async () => { if (await actions.run(() => setTable(event.id, next[0], next[1], changing))) close(); }}
        >
          {next.length < 2 ? 'Pick two' : 'Put Them On'}
        </Button>
        {actions.error && <p role="alert" className="mt-3 text-sm text-red-500">{actions.error}</p>}
      </Modal>
    </>
  );
}
