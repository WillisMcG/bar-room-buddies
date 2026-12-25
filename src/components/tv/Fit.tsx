'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Makes its content as large as the space allows. */
export default function Fit({ children }: { children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const [box, content] = [outer.current!, inner.current!];
    const measure = () => setScale(Math.min(box.clientWidth / content.offsetWidth, box.clientHeight / content.offsetHeight, 2.5));
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={outer} className="relative h-full w-full overflow-hidden">
      <div ref={inner} className="absolute left-1/2 top-1/2 w-max" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}
