'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import type { EventActions } from '@/hooks/useEvent';
import { namePair, type EventDetail } from '@/lib/venues/events';

/** Lets pairs change their team name. Shows nothing for singles. */
export default function RenamePair({ event, actions }: { event: EventDetail; actions: EventActions }) {
  const [open, setOpen] = useState(false);
  const [names, setNames] = useState<Record<number, string>>({});
  if (event.mode === 'singles' || !event.can_score) return null;
  return (
    <>
      <Button variant="ghost" className="w-full" onClick={() => { actions.clearError(); setNames({}); setOpen(true); }}>
        Team Names
      </Button>
      <Modal isOpen={open} onClose={() => { setOpen(false); actions.clearError(); }} title="Team Names">
        <div className="space-y-4 max-h-[60vh] overflow-y-auto">
          {event.entries.map((entry) => {
            const name = names[entry.entry] ?? entry.name;
            return (
              <form
                key={entry.entry}
                className="flex items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void actions.run(() => namePair(event.id, entry.entry, name));
                }}
              >
                <Input
                  id={`pair-${entry.entry}`}
                  label={entry.players.map((p) => p.name).join(' & ')}
                  value={name}
                  maxLength={60}
                  onChange={(e) => setNames({ ...names, [entry.entry]: e.target.value })}
                />
                <Button type="submit" variant="secondary" disabled={actions.busy || !name.trim() || name.trim() === entry.name}>Save</Button>
              </form>
            );
          })}
        </div>
        {actions.error && <p role="alert" className="mt-3 text-sm text-red-500">{actions.error}</p>}
      </Modal>
    </>
  );
}
