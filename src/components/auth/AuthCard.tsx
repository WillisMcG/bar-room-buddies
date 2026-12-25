import type { ReactNode } from 'react';

/** The frame around the pages for a forgotten password. */
export default function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-950 dark:bg-gray-900 flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-md">
        <div className="mx-auto mb-4 w-14 h-14 bg-green-600 rounded-xl flex items-center justify-center">
          <span className="text-2xl font-bold text-white">BB</span>
        </div>
        <h1 className="mb-8 text-center text-3xl font-bold text-white">{title}</h1>
        <div className="space-y-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg p-6 text-gray-700 dark:text-gray-300">
          {children}
        </div>
      </div>
    </div>
  );
}
