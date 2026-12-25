import { useEffect, useState } from 'react';

const SLOW_MS = 1500;

/** Shown while a score is on its way. Only warns when it is taking too long. */
export default function Saving() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return slow
    ? <span className="text-yellow-600 dark:text-yellow-500">Not saved yet. Trying...</span>
    : <span className="text-gray-500">Saving...</span>;
}
