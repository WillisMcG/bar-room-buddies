'use client';

import { useEffect } from 'react';
import { NEW_SITE } from '@/new-site';

const RETRY_MS = 5000;

/** Moves a venue's TV to the new address. It takes its secret along, so it does not need connecting again. */
export default function TvPage() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const go = async () => {
      try {
        // Leaving while the connection is down would strand the TV on an error page
        await fetch(`${NEW_SITE}/tv/version`, { mode: 'no-cors', cache: 'no-store' });
        const token = window.localStorage.getItem('brb_tv');
        window.location.replace(`${NEW_SITE}/tv${token ? `#tv=${token}` : ''}`);
      } catch {
        timer = setTimeout(() => void go(), RETRY_MS);
      }
    };
    void go();
    return () => clearTimeout(timer);
  }, []);

  return <p style={{ padding: '40vh 0', textAlign: 'center', fontSize: '2vw' }}>Loading...</p>;
}
