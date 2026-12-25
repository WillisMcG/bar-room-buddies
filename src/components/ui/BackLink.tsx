import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export default function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-sm text-gray-500 mt-2 mb-2">
      <ArrowLeft className="w-4 h-4" /> {children}
    </Link>
  );
}
