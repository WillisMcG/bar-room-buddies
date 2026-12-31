import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy | Bar Room Buddies',
  description: 'What Bar Room Buddies keeps about you, who can see it, and how to delete it.',
};

const EMAIL = 'support@pool-league-manager.com';
const link = 'font-medium text-green-700 underline dark:text-green-400';

function Part({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-8 space-y-3">
      <h2 className="text-lg font-bold text-gray-900 dark:text-white">{title}</h2>
      {children}
    </section>
  );
}

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-8 text-sm leading-relaxed text-gray-700 dark:text-gray-300">
      <Link href="/" className={link}>Bar Room Buddies</Link>
      <h1 className="mt-4 text-2xl font-bold text-gray-900 dark:text-white">Privacy Policy</h1>
      <p className="text-gray-500">Last updated December 31, 2026</p>
      <p className="mt-4">
        Bar Room Buddies keeps score and stats for games played at venues. It shares accounts with Pool League Manager, so one account works on both.
      </p>

      <Part title="What we keep">
        <ul className="list-disc space-y-2 pl-5">
          <li><b>Your account:</b> your name and email address. If you use a password, only a scrambled copy of it is stored.</li>
          <li><b>What you do here:</b> the venues you join, when you check in, your teams, and the games you play with their scores.</li>
          <li><b>Guests:</b> the names venues add for people who play without an account.</li>
          <li><b>Technical records:</b> things like your IP address and browser, used to run the service and keep it safe.</li>
        </ul>
      </Part>

      <Part title="Signing in with Google or Facebook">
        <p>
          We receive your name, your email address, your account number there, and a link to your profile picture. We use them only to sign you in and
          name your account. We never see your password, your friends or your messages, and we never post anything.
        </p>
      </Part>

      <Part title="Who can see it">
        <p>
          People at a venue you join can see your name, whether you are checked in, and your games there. A venue&apos;s TV shows the names and scores of the
          people playing. Other players are not shown your email address.
        </p>
        <p>
          Supabase stores our data and handles signing in, and Vercel runs the website. We do not sell your information or use it for ads. We may share it if the law requires it.
        </p>
      </Part>

      <Part id="delete" title="Deleting your account and data">
        <p>
          Email <a href={`mailto:${EMAIL}?subject=Delete%20my%20account`} className={link}>{EMAIL}</a> from the address on your account and ask us to
          delete it. We will do it within 30 days.
        </p>
        <p>
          This removes your name, email address, sign-in, venue memberships and check-ins, on Pool League Manager too. Scores of games you played stay in the venue&apos;s history under &quot;Former player&quot;.
        </p>
        <p>
          You can also remove our access in your Google or Facebook settings. That stops us from signing you in that way, but does not delete your account here.
        </p>
      </Part>

      <Part title="Questions">
        <p>Email <a href={`mailto:${EMAIL}`} className={link}>{EMAIL}</a>.</p>
      </Part>
    </main>
  );
}
