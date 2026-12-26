'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import type { FinalScore } from '@/lib/venues/events';

interface FormProps {
  winner: string;
  loser: string;
  playTo: number | null;
  onSave: (score: FinalScore) => void;
}

const parse = (text: string) => (/^-?\d{1,3}$/.test(text) ? Number(text) : undefined);

function Form({ winner, loser, playTo, onSave }: FormProps) {
  const [won, setWon] = useState(playTo === null ? '' : String(playTo));
  const [lost, setLost] = useState('');
  const score = [parse(won), parse(lost)];
  const wrong = score[0] !== undefined && score[1] !== undefined && score[0] <= score[1];
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (score[0] !== undefined && score[1] !== undefined && !wrong) onSave([score[0], score[1]]);
      }}
    >
      <Input id="winner-score" label={`${winner} (won)`} inputMode="numeric" value={won} onChange={(e) => setWon(e.target.value.replace(/\D/g, '').slice(0, 3))} />
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Input
            id="loser-score"
            label={loser}
            inputMode="numeric"
            autoFocus
            value={lost}
            onChange={(e) => setLost((e.target.value.trim().startsWith('-') ? '-' : '') + e.target.value.replace(/\D/g, '').slice(0, 3))}
          />
        </div>
        {/* Number keypads on phones have no minus sign */}
        <Button type="button" variant="secondary" aria-label="Below zero" aria-pressed={lost.startsWith('-')} onClick={() => setLost(lost.startsWith('-') ? lost.slice(1) : `-${lost}`)}>
          +/−
        </Button>
      </div>
      {wrong && <p role="alert" className="text-sm text-red-500">The winner needs the higher score.</p>}
      <Button type="submit" className="w-full" disabled={score[0] === undefined || score[1] === undefined || wrong}>Save Score</Button>
    </form>
  );
}

/** Asks for the score of a finished card game. Open while winner is set. */
export default function FinalScoreDialog({ winner, onClose, ...rest }: Omit<FormProps, 'winner'> & { winner: string | null; onClose: () => void }) {
  return (
    <Modal isOpen={winner !== null} onClose={onClose} title="Final score">
      {winner !== null && <Form winner={winner} {...rest} />}
    </Modal>
  );
}
