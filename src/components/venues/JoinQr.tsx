'use client';

import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';

/** The venue's QR code. It always sits on white, so phones can read it in dark mode. */
export default function JoinQr({ code, className }: { code: string; className?: string }) {
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  return (
    <div className={`aspect-square bg-white ${className ?? ''}`}>
      {origin && (
        <QRCodeSVG value={`${origin}/join/${code}`} level="M" marginSize={4} title="Check-in QR code" className="h-full w-full" />
      )}
    </div>
  );
}
