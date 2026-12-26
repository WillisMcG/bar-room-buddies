'use client';

import { useEffect, useRef, useState } from 'react';
import Qr from '@/components/ui/Qr';
import JoinQr from '@/components/venues/JoinQr';
import { slidesFor } from '@/components/tv/slides';
import { getTvScreen, tvIdentity, tvLabel, type TvScreen } from '@/lib/venues/tv';

const REFRESH_MS = 4000;
const SLIDE_MS = 15000;
/** A TV stays on for weeks, so it picks up new versions of the app by itself. */
const VERSION_MS = 60 * 1000;
/** Starts fresh now and then, in case something got stuck. */
const RELOAD_MS = 6 * 60 * 60 * 1000;

/** The version now published. Null when it cannot be read, such as on a Wi-Fi sign-in page. */
async function publishedVersion(): Promise<string | null> {
  try {
    const res = await fetch('/tv/version', { cache: 'no-store' });
    const text = res.ok ? await res.text() : '';
    return /^\d+$/.test(text) ? text : null;
  } catch {
    return null;
  }
}

/** What a venue's TV shows. It has no account: a manager connects it by scanning its code. */
export default function TvPage() {
  // undefined: not loaded yet. null: not connected.
  const [data, setData] = useState<TvScreen | null | undefined>(undefined);
  const [hash, setHash] = useState('');
  const [error, setError] = useState('');
  const [turn, setTurn] = useState(0);
  const online = useRef(false);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const start = async () => {
      let identity: Awaited<ReturnType<typeof tvIdentity>>;
      try {
        identity = await tvIdentity();
      } catch {
        setError('This browser cannot be used as a TV screen. Try another browser, and turn off private browsing.');
        return;
      }
      if (stopped) return;
      setHash(identity.hash);
      const load = async () => {
        try {
          const next = await getTvScreen(identity.token);
          if (stopped) return;
          online.current = true;
          setData(next);
          setError('');
        } catch {
          online.current = false;
          if (!stopped) setError('Connection lost. Trying again...');
        }
        if (!stopped) timer = setTimeout(() => void load(), REFRESH_MS);
      };
      await load();
    };
    void start();
    const slides = setInterval(() => setTurn((n) => n + 1), SLIDE_MS);
    const reload = setInterval(() => { if (online.current) window.location.reload(); }, RELOAD_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(slides);
      clearInterval(reload);
    };
  }, []);

  useEffect(() => {
    let current: string | null = null;
    const check = async () => {
      const latest = await publishedVersion();
      if (latest && current && latest !== current) window.location.reload();
      current ??= latest;
    };
    void check();
    const timer = setInterval(() => void check(), VERSION_MS);
    return () => clearInterval(timer);
  }, []);

  // Keep the screen on, where the browser allows it
  useEffect(() => {
    const stayOn = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {}); };
    stayOn();
    document.addEventListener('visibilitychange', stayOn);
    return () => document.removeEventListener('visibilitychange', stayOn);
  }, []);

  // Sizes on this page follow the screen, so it looks the same on any TV
  useEffect(() => {
    const root = document.documentElement;
    root.style.fontSize = 'min(1.25vw, 2.22vh)';
    return () => { root.style.fontSize = ''; };
  }, []);

  const slides = data ? slidesFor(data) : [];
  const slide = slides[turn % slides.length];

  return (
    <div className="dark">
      <div className="fixed inset-0 flex flex-col bg-gray-950 p-8 text-white" style={{ backgroundImage: 'radial-gradient(ellipse at top, #0a4a24, #030712 75%)' }}>
        {data && slide ? (
          <>
            <header className="mb-5 flex items-center gap-4">
              {data.venue.logo_url && <img src={data.venue.logo_url} alt="" className="h-14 w-14 rounded-lg object-contain" />}
              <p className="max-w-[30%] truncate text-3xl font-bold text-gray-200">{data.venue.name}</p>
              <div className="min-w-0 flex-1 text-right">
                <h1 className="truncate text-4xl font-black">{slide.title}</h1>
                {slide.subtitle && <p className="truncate text-xl text-gray-300">{slide.subtitle}</p>}
              </div>
            </header>
            <main key={slide.key} className="min-h-0 flex-1">{slide.body}</main>
            <footer className={slide.fills ? 'absolute bottom-8 right-8 flex h-48' : 'mt-5 flex h-48 shrink-0 gap-3'}>
              {!slide.fills && <div data-testid="tv-strip" className="flex min-w-0 flex-1 gap-3">{slide.footer}</div>}
              {data.code && (
                <div data-testid="tv-qr" className="ml-3 flex w-40 shrink-0 flex-col justify-between text-center">
                  <p className="text-lg font-semibold leading-tight">Scan to check in</p>
                  <JoinQr code={data.code} className="w-40 overflow-hidden rounded-lg" />
                </div>
              )}
            </footer>
          </>
        ) : data === null ? (
          <div className="m-auto flex items-center gap-16">
            <Qr path={`/tv/connect/${hash}`} title="Connect this TV" className="w-96 overflow-hidden rounded-xl" />
            <div className="max-w-xl">
              <h1 className="text-5xl font-bold">Connect this TV</h1>
              <p className="mt-6 text-2xl text-gray-300">Scan the code with a phone. The venue&apos;s owner or a manager needs to sign in.</p>
              <p className="mt-6 text-2xl text-gray-300">This TV is <span className="font-mono font-bold text-white">{tvLabel(hash)}</span></p>
            </div>
          </div>
        ) : !error && <p className="m-auto text-2xl text-gray-400">Loading...</p>}
        {error && <p role="status" className={data ? 'absolute bottom-2 left-8 text-base text-yellow-500' : 'm-auto text-2xl text-yellow-500'}>{error}</p>}
      </div>
    </div>
  );
}
