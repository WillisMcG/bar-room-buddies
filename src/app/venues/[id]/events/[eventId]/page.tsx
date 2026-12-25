'use client';

import { useParams } from 'next/navigation';
import EventScreen from '@/components/events/EventScreen';
import MatchView from '@/components/events/MatchView';
import OpenTableView from '@/components/events/OpenTableView';
import RoundRobinView from '@/components/events/RoundRobinView';
import TournamentView from '@/components/events/TournamentView';

const VIEWS = {
  match: MatchView,
  open_table: OpenTableView,
  tournament: TournamentView,
  team_round_robin: RoundRobinView,
};

export default function EventPage() {
  const { id, eventId } = useParams<{ id: string; eventId: string }>();
  return (
    <EventScreen eventId={eventId} back={{ href: `/venues/${id}`, label: 'Venue' }}>
      {(event, actions) => {
        const View = VIEWS[event.kind];
        return <View event={event} actions={actions} />;
      }}
    </EventScreen>
  );
}
