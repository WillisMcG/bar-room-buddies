'use client';

import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import Button from '@/components/ui/Button';
import type { Venue } from '@/lib/venues/api';
import { imageToLogo } from '@/lib/venues/logo';

const COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#22c55e', '#14b8a6', '#3b82f6',
  '#6366f1', '#8b5cf6', '#d946ef', '#ec4899', '#64748b', '#1e293b',
];

interface BrandingFormProps {
  venue: Venue;
  busy: boolean;
  save: (changes: Partial<Pick<Venue, 'accent_color' | 'logo_url'>>) => void;
}

/** The logo and color everyone at the venue sees at the top of the app. */
export default function BrandingForm({ venue, busy, save }: BrandingFormProps) {
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');

  return (
    <div className="mt-5 pt-5 border-t border-gray-100 dark:border-gray-700">
      <p className="text-sm font-medium text-gray-900 dark:text-white mb-2">Logo</p>
      <div className="flex items-center gap-3">
        {venue.logo_url && <img src={venue.logo_url} alt="Venue logo" className="w-12 h-12 rounded object-cover" />}
        <input
          ref={file}
          type="file"
          accept="image/*"
          aria-label="Logo file"
          className="hidden"
          onChange={async (e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (!chosen) return;
            setError('');
            try {
              save({ logo_url: await imageToLogo(chosen) });
            } catch {
              setError('That file could not be used. Try a different picture.');
            }
          }}
        />
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => file.current?.click()}>
          <Upload className="w-4 h-4 mr-1" /> {venue.logo_url ? 'Change' : 'Upload'}
        </Button>
        {venue.logo_url && <Button variant="ghost" size="sm" disabled={busy} onClick={() => save({ logo_url: null })}>Remove</Button>}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-500">{error}</p>}

      <p className="text-sm font-medium text-gray-900 dark:text-white mt-5 mb-2">Color</p>
      <div className="grid grid-cols-6 gap-2">
        {COLORS.map((color) => (
          <button
            key={color}
            aria-label={`Color ${color}`}
            aria-pressed={venue.accent_color === color}
            disabled={busy}
            onClick={() => save({ accent_color: color })}
            className={`h-10 rounded-lg ${venue.accent_color === color ? 'ring-2 ring-offset-2 ring-gray-500 dark:ring-offset-gray-800' : ''}`}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
    </div>
  );
}
