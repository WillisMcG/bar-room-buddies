'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import type { EventActions } from '@/hooks/useEvent';
import { endEvent, type EventDetail } from '@/lib/venues/events';

const KEEP = {
  open_table: { button: 'End Table', text: 'Every game played counts. A table also ends by itself 3 hours after it was last used.' },
  tournament: { button: 'End Early', text: 'The games played so far count, but nobody wins the tournament. This cannot be undone.' },
  team_round_robin: { button: 'End Early', text: 'The games played so far count, and the team ahead wins. This cannot be undone.' },
};

/** Ends an event, or removes one that was started by mistake or has a wrong result. */
export default function EndEvent({ event, actions }: { event: EventDetail; actions: EventActions }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const active = event.status === 'active';
  if (active ? !event.can_manage : event.status !== 'completed' || !event.can_void) return null;

  const keep = active && event.kind !== 'match' ? KEEP[event.kind] : null;
  const label = keep?.button ?? (active ? 'Stop Match' : 'Void Result');
  const close = () => { setOpen(false); actions.clearError(); };
  const blocked = actions.busy || Object.keys(actions.unsaved).length > 0;

  return (
    <>
      <Button variant="ghost" className="w-full text-red-500" onClick={() => { actions.clearError(); setOpen(true); }}>
        {label}
      </Button>
      <Modal isOpen={open} onClose={close} title={`${label}?`}>
        {keep && (
          <>
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">{keep.text}</p>
            <Button
              className="w-full mb-5"
              disabled={blocked}
              onClick={async () => { if (await actions.run(() => endEvent(event.id, false))) close(); }}
            >
              End and Keep Games
            </Button>
          </>
        )}
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">
          {keep ? 'Started by mistake? Discard it, and none of its games count.'
            : active ? 'This match has no result yet, so it will not count for anyone.'
              : 'It is removed from the history, and none of its games count. This cannot be undone.'}
        </p>
        <Button
          variant="danger"
          className="w-full"
          disabled={blocked}
          onClick={async () => {
            if (await actions.run(() => endEvent(event.id, true))) router.push(`/venues/${event.place_id}`);
          }}
        >
          {keep ? 'Discard Everything' : label}
        </Button>
        {actions.error && <p role="alert" className="mt-3 text-sm text-red-500">{actions.error}</p>}
      </Modal>
    </>
  );
}
