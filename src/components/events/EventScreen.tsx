'use client';

import type { ReactNode } from 'react';
import PageWrapper from '@/components/layout/PageWrapper';
import BackLink from '@/components/ui/BackLink';
import { useEvent, type EventActions } from '@/hooks/useEvent';
import type { EventDetail } from '@/lib/venues/events';

interface EventScreenProps {
  eventId: string;
  back: { href: string; label: string };
  children: (event: EventDetail, actions: EventActions) => ReactNode;
}

/** Loads an event, keeps it current, and says so when the connection drops. */
export default function EventScreen({ eventId, back, children }: EventScreenProps) {
  const { event, disconnected, actions } = useEvent(eventId);
  return (
    <PageWrapper>
      <BackLink href={back.href}>{back.label}</BackLink>
      {event ? (
        <>
          {disconnected && Object.keys(actions.unsaved).length === 0 && (
            <p role="status" className="text-sm text-yellow-600 dark:text-yellow-500 text-center mb-4">Connection lost. Reconnecting...</p>
          )}
          {children(event, actions)}
        </>
      ) : (
        <p role={disconnected ? 'alert' : undefined} className="text-sm text-gray-500 text-center py-12">
          {event === null ? 'This game does not exist, or you are not a member of its venue.'
            : disconnected ? 'Could not load this. Trying again...' : 'Loading...'}
        </p>
      )}
    </PageWrapper>
  );
}
