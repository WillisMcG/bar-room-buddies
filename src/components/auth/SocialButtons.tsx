'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { SOCIAL_LABELS, type SocialProvider } from '@/lib/social';

const BUTTONS: { provider: SocialProvider; look: string; logo: JSX.Element }[] = [
  {
    provider: 'google',
    look: 'border-gray-300 bg-white text-gray-800 hover:bg-gray-50',
    logo: (
      <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
    ),
  },
  {
    provider: 'facebook',
    look: 'border-[#1877F2] bg-[#1877F2] text-white hover:bg-[#166FE5]',
    logo: (
      <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
        <path fill="currentColor" d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.96.93-1.96 1.89v2.25h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07z" />
      </svg>
    ),
  },
];

/** Each button shows once that sign-in is turned on in the database's settings, and nothing before that. */
export default function SocialButtons({ next, onError }: { next: string; onError: (message: string) => void }) {
  const { signInWith } = useAuth();
  const [on, setOn] = useState<Partial<Record<SocialProvider, boolean>>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
    })
      .then((response) => response.json())
      .then((settings) => setOn(settings.external ?? {}))
      .catch(() => undefined);
    // Coming back with the browser's Back button can restore the page as it was left
    const reset = () => setBusy(false);
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  const buttons = BUTTONS.filter(({ provider }) => on[provider] === true);
  if (buttons.length === 0) return null;
  return (
    <div className="mb-6">
      <div className="space-y-3">
        {buttons.map(({ provider, look, logo }) => (
          <button
            key={provider}
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const { error } = await signInWith(provider, next);
              if (error) {
                onError(`Could not reach ${SOCIAL_LABELS[provider]}. Try again.`);
                setBusy(false);
              }
            }}
            className={`w-full flex items-center justify-center gap-3 rounded-lg border px-6 py-3 font-medium disabled:opacity-50 ${look}`}
          >
            {logo}
            Continue with {SOCIAL_LABELS[provider]}
          </button>
        ))}
      </div>
      <p className="mt-6 flex items-center gap-3 text-xs text-gray-500 before:h-px before:flex-1 before:bg-gray-200 after:h-px after:flex-1 after:bg-gray-200 dark:before:bg-gray-700 dark:after:bg-gray-700">
        or use email
      </p>
    </div>
  );
}
