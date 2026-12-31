import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Bar Room Buddies', robots: { index: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: '#030712', color: '#fff', fontFamily: 'system-ui, sans-serif' }}>{children}</body>
    </html>
  );
}
