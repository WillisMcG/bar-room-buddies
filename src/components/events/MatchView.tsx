import type { EventActions } from '@/hooks/useEvent';
import type { EventDetail } from '@/lib/venues/events';
import { MODE_LABELS } from '@/lib/venues/events';
import EndEvent from './EndEvent';
import EventTables from './EventTables';
import RackScorer from './RackScorer';
import RenamePair from './RenamePair';

export default function MatchView({ event, actions }: { event: EventDetail; actions: EventActions }) {
  return (
    <>
      <h1 className="text-xl font-bold text-gray-900 dark:text-white text-center">
        {event.mode === 'singles' ? 'Match' : `${MODE_LABELS[event.mode]} match`}
      </h1>
      {event.games[0]
        ? <RackScorer event={event} game={event.games[0]} actions={actions} />
        : <p className="text-sm text-gray-500 text-center py-8">This match was stopped. It does not count.</p>}
      <EventTables event={event} actions={actions} />
      <RenamePair event={event} actions={actions} />
      <EndEvent event={event} actions={actions} />
    </>
  );
}
