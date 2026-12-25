'use client';

import { useLayoutEffect, useRef } from 'react';

const SMALLEST = 0.6;

/** Always shows the whole name: smaller when it is long, then on more lines. */
export default function FitName({ children }: { children: string | null }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const span = ref.current!;
    const box = span.parentElement!;
    const fit = () => {
      span.style.cssText = 'white-space: nowrap';
      const scale = Math.min(1, box.clientWidth / span.offsetWidth);
      if (scale === 1) return;
      span.style.cssText = scale >= SMALLEST
        ? `white-space: nowrap; font-size: ${Math.floor(scale * 100) / 100}em`
        : `display: block; white-space: normal; font-size: ${SMALLEST}em; line-height: 1.1; overflow-wrap: anywhere`;
    };
    fit();
    let width = box.clientWidth;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      fit();
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [children]);

  return <span className="block min-w-0 flex-1"><span ref={ref}>{children}</span></span>;
}
