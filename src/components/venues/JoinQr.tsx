import Qr from '@/components/ui/Qr';

/** The code people scan to check in at a venue. */
export default function JoinQr({ code, className }: { code: string; className?: string }) {
  return <Qr path={`/join/${code}`} title="Check-in QR code" className={className} />;
}
