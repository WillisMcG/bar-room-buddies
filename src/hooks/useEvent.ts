import { useCallback, useEffect, useRef, useState } from 'react';
import { ConnectionError } from '@/lib/venues/api';
import { getEvent, type EventDetail } from '@/lib/venues/events';

const REFRESH_MS = 4000;
const RETRY_MS = 3000;

interface Unsaved<T> {
  value: T;
  send: () => Promise<unknown>;
}

export interface EventActions<T = unknown> {
  /** Runs a change and reloads. Returns false, and sets error, when it fails. */
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  /** Saves a score. If the connection is down it is kept and sent again until it gets through. */
  save: (key: string, value: T, send: () => Promise<unknown>) => void;
  /** Scores the server has not confirmed yet. */
  unsaved: Record<string, T>;
  busy: boolean;
  error: string;
  clearError: () => void;
}

/** An event that keeps itself up to date while people score it on several devices. */
export function useEvent<T = unknown>(eventId: string) {
  // undefined: not loaded yet. null: no such event, or not a member.
  const [event, setEvent] = useState<EventDetail | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [disconnected, setDisconnected] = useState(false);
  const [pending, setPending] = useState<Record<string, Unsaved<T>>>({});
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const next = await getEvent(eventId);
      // A slow answer must not overwrite a newer one
      if (request !== latest.current) return;
      setEvent(next);
      setDisconnected(false);
    } catch {
      if (request === latest.current) setDisconnected(true);
    }
  }, [eventId]);

  // Other people score on their own phones, so keep checking while it is on
  const isLive = event === undefined || event?.status === 'active';
  useEffect(() => {
    void load();
    if (!isLive) return;
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load, isLive]);

  const send = useCallback(async (key: string, entry: Unsaved<T>) => {
    try {
      await entry.send();
    } catch (err) {
      if (err instanceof ConnectionError) return; // stays unsaved and is sent again
      setError((err as Error).message);
    }
    await load();
    setPending(({ [key]: _saved, ...rest }) => rest);
  }, [load]);

  const save = useCallback((key: string, value: T, action: () => Promise<unknown>) => {
    const entry = { value, send: action };
    setError('');
    setPending((current) => ({ ...current, [key]: entry }));
    void send(key, entry);
  }, [send]);

  const hasUnsaved = Object.keys(pending).length > 0;
  useEffect(() => {
    if (!hasUnsaved) return;
    const retry = () => Object.entries(pending).forEach(([key, entry]) => void send(key, entry));
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const timer = setInterval(retry, RETRY_MS);
    window.addEventListener('online', retry);
    window.addEventListener('beforeunload', warn);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', retry);
      window.removeEventListener('beforeunload', warn);
    };
  }, [hasUnsaved, pending, send]);

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await load();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, [load]);

  const unsaved = Object.fromEntries(Object.entries(pending).map(([key, { value }]) => [key, value])) as Record<string, T>;
  const actions: EventActions<T> = { run, save, unsaved, busy, error, clearError: () => setError('') };
  return { event, disconnected, actions };
}
