'use client';

import { useCallback } from 'react';
import { useParams } from 'next/navigation';
import { Printer } from 'lucide-react';
import PageWrapper from '@/components/layout/PageWrapper';
import BackLink from '@/components/ui/BackLink';
import Button from '@/components/ui/Button';
import LoadState from '@/components/ui/LoadState';
import JoinQr from '@/components/venues/JoinQr';
import { useLoad } from '@/hooks/useLoad';
import { formatCode, getVenue } from '@/lib/venues/api';

/** A sign to print and put on the wall. Only the sign itself is printed. */
export default function VenueQrPage() {
  const { id } = useParams<{ id: string }>();
  const { data: details, error, reload } = useLoad(useCallback(() => getVenue(id), [id]));
  const code = details?.venue.closed_at ? null : details?.code;

  return (
    <PageWrapper>
      <div className="print:hidden"><BackLink href={`/venues/${id}/manage`}>Manage</BackLink></div>
      {details === undefined ? (
        <LoadState error={error} retry={() => void reload()} />
      ) : !details || !code ? (
        <p className="py-12 text-center text-sm text-gray-500">
          {details?.venue.closed_at ? 'This venue is closed, so nobody can check in.' : 'Only owners and managers can see the QR code.'}
        </p>
      ) : (
        <>
          <div data-testid="poster" className="rounded-xl bg-white px-6 py-8 text-center text-black print:p-0">
            {details.venue.logo_url && <img src={details.venue.logo_url} alt="" className="mx-auto mb-3 h-20 w-20 rounded-lg object-contain" />}
            <h1 className="break-words text-3xl font-bold print:text-6xl">{details.venue.name}</h1>
            <p className="mt-1 text-lg print:mt-4 print:text-3xl">Scan to check in and play</p>
            <JoinQr code={code} className="mx-auto w-full max-w-sm print:max-w-[6in]" />
            <p className="text-sm print:text-xl">
              Or enter this code in Bar Room Buddies: <span className="whitespace-nowrap font-mono font-bold">{formatCode(code)}</span>
            </p>
          </div>
          <Button size="lg" className="mt-4 w-full print:hidden" onClick={() => window.print()}>
            <Printer className="mr-2 h-5 w-5" /> Print
          </Button>
        </>
      )}
    </PageWrapper>
  );
}
