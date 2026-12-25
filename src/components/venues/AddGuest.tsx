'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { addGuest } from '@/lib/venues/api';

/** Adds someone without an account to the venue. */
export default function AddGuest({ placeId, onAdded }: { placeId: string; onAdded: (guestId: string) => Promise<unknown> | void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          const { id } = await addGuest(placeId, name.trim());
          setName('');
          await onAdded(id);
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex gap-2">
        <Input
          aria-label="Guest name"
          placeholder="Add a guest, no account needed"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
        />
        <Button type="submit" aria-label="Add guest" disabled={busy || !name.trim()}>
          <Plus className="w-4 h-4" />
        </Button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-500">{error}</p>}
    </form>
  );
}
