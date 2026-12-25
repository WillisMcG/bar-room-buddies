'use client';

import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';

/** A QR code for a page of this app. It always sits on white, so phones can read it in dark mode. */
export default function Qr({ path, title, className }: { path: string; title: string; className?: string }) {
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  return (
    <div className={`aspect-square bg-white ${className ?? ''}`}>
      {origin && <QRCodeSVG value={origin + path} level="M" marginSize={4} title={title} className="h-full w-full" />}
    </div>
  );
}
