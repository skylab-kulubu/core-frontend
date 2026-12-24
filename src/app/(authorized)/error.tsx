'use client';

import { useRouter } from 'next/navigation';
import { startTransition, useEffect } from 'react';
import { RouteErrorState } from '@/components/chrome/PageState';
import { reloadPage } from '@/lib/reload-page';
import { isVersionSkew, recoverFromVersionSkew } from '@/lib/version-skew';

/**
 * A page that threw while drawing: said inside the chrome, with a retry. The error goes
 * to the console for whoever looks; the retry reads the page again from the server too
 * (a server component's error is not cured by drawing it again on the client).
 * A page older than the server is loaded again whole (src/lib/version-skew.ts).
 */
export default function AuthorizedError({ error, reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  useEffect(() => {
    console.error(error);
    let here = true;
    void recoverFromVersionSkew(error, reloadPage, () => here);
    return () => {
      here = false;
    };
  }, [error]);
  return (
    <RouteErrorState
      onRetry={() => {
        if (isVersionSkew(error)) return reloadPage();
        startTransition(() => {
          router.refresh();
          reset();
        });
      }}
    />
  );
}
