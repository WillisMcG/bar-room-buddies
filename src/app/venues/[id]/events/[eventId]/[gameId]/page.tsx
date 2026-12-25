'use client';

import { useParams } from 'next/navigation';
import EventScreen from '@/components/events/EventScreen';
import RackScorer from '@/components/events/RackScorer';
import { isReady } from '@/lib/venues/bracket';

/** One game of a tournament. */
export default function TournamentGamePage() {
  const { id, eventId, gameId } = useParams<{ id: string; eventId: string; gameId: string }>();
  return (
    <EventScreen eventId={eventId} back={{ href: `/venues/${id}/events/${eventId}`, label: 'Tournament' }}>
      {(event, actions) => {
        const game = event.games.find((g) => g.id === gameId);
        return game && (isReady(game) || game.status === 'completed')
          ? <RackScorer event={event} game={game} actions={actions} />
          : <p className="text-sm text-gray-500 text-center py-12">This game cannot be played yet.</p>;
      }}
    </EventScreen>
  );
}
