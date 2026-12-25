'use client';

import Link from 'next/link';
import { useTheme } from '@/contexts/ThemeContext';
import { useVenue } from '@/contexts/VenueContext';
import { Sun, Moon, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';

export default function Header() {
  const { theme, toggleTheme } = useTheme();
  const { branding } = useVenue();
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    setIsOnline(navigator.onLine);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return (
    <header className="print:hidden sticky top-0 z-40 bg-white/80 dark:bg-gray-900/80 backdrop-blur-md border-b border-gray-200 dark:border-gray-800">
      <div className="flex items-center justify-between h-14 px-4 max-w-lg mx-auto">
        <Link href="/" className="flex items-center gap-2 min-w-0">
          {branding?.logo_url ? (
            <img src={branding.logo_url} alt="" className="w-7 h-7 rounded" />
          ) : (
            <div
              className="w-7 h-7 shrink-0 rounded flex items-center justify-center text-white font-bold text-xs"
              style={{ backgroundColor: 'var(--accent-color)' }}
            >
              {(branding?.name ?? 'BB').slice(0, 2).toUpperCase()}
            </div>
          )}
          <span className="truncate font-bold text-gray-900 dark:text-white text-sm">
            {branding?.name ?? 'Bar Room Buddies'}
          </span>
        </Link>

        <div className="flex items-center gap-2">
          {!isOnline && (
            <div className="flex items-center gap-1 text-yellow-500 text-xs">
              <WifiOff className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Offline</span>
            </div>
          )}
          <button
            onClick={toggleTheme}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-gray-500 dark:text-gray-400" />
            ) : (
              <Moon className="w-4 h-4 text-gray-500" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}