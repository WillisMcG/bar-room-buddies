import Button from './Button';

/** What a page shows until its data is there. */
export default function LoadState({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="text-center py-12">
      {error ? (
        <>
          <p role="alert" className="text-sm text-gray-600 dark:text-gray-300 mb-3">{error}</p>
          <Button variant="secondary" size="sm" onClick={retry}>Try Again</Button>
        </>
      ) : (
        <p className="text-sm text-gray-500">Loading...</p>
      )}
    </div>
  );
}
