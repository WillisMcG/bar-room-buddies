'use client';

import { usePathname } from 'next/navigation';
import Header from './Header';
import BottomNav from './BottomNav';

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // Signing in and checking in have nowhere else to go yet, and a TV shows only its screen
  if (['/login', '/forgot-password', '/reset-password', '/tv', '/privacy'].includes(pathname) || pathname.startsWith('/join/')) {
    return <>{children}</>;
  }

  return (
    <>
      <Header />
      <main>{children}</main>
      <BottomNav />
    </>
  );
}