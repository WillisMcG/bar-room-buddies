import { useCallback, useEffect, useRef, useState } from 'react';

/** Loads data for a page. request must be stable (useCallback), and a new one loads again. */
export function useLoad<T>(request: () => Promise<T>) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState('');
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const id = ++latest.current;
    setError('');
    try {
      const next = await request();
      if (id === latest.current) setData(next);
    } catch (err) {
      if (id === latest.current) setError((err as Error).message);
    }
  }, [request]);

  useEffect(() => { void reload(); }, [reload]);
  return { data, error, reload };
}
