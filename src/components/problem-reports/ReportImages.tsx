'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { LoadError } from '@/components/chrome/LoadError';
import { ProblemError } from '@/lib/api/core';
import { problemReportsApi } from '@/lib/api/problem-reports';
import { reportGone, reportProblem } from '@/lib/problem-reports';

async function readImages(reportId: string): Promise<Blob[]> {
  const links = await problemReportsApi.imageLinks(reportId);
  return Promise.all((links ?? []).map((link) => problemReportsApi.image(link)));
}

/**
 * A report's screenshots. They are private: fetched with links for this reader alone and drawn
 * from memory, which is freed when the report closes. A core with screenshots off, and a report
 * without one, draw nothing.
 */
export function ReportImages({
  reportId,
  onRefused,
}: {
  reportId: string;
  /** core refused the screenshots: the report is read again to tell whether it is gone too. */
  onRefused: () => void;
}) {
  const [urls, setUrls] = useState<string[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const live = useRef(true);
  const made = useRef<string[]>([]);

  const read = useCallback(async () => {
    try {
      const blobs = await readImages(reportId).catch((err: unknown) => {
        // The link ran out, or the access went: new links tell which
        if (reportGone(err) && (err as ProblemError).code) return readImages(reportId);
        throw err;
      });
      if (!live.current) return;
      made.current.forEach((url) => URL.revokeObjectURL(url));
      made.current = blobs.map((blob) => URL.createObjectURL(blob));
      setUrls(made.current);
      setFailed(null);
    } catch (err) {
      if (!live.current) return;
      // A bare 404 is a core without the route: screenshots are off
      if (reportGone(err) && !(err as ProblemError).code) return;
      setFailed(reportProblem(err, 'Ekran görüntüleri yüklenemedi.'));
      if (reportGone(err)) onRefused();
    }
  }, [reportId, onRefused]);

  useEffect(() => {
    live.current = true;
    void read();
    return () => {
      live.current = false;
      made.current.forEach((url) => URL.revokeObjectURL(url));
      made.current = [];
    };
  }, [read]);

  if (failed) return <LoadError title={failed} onRetry={read} />;
  if (!urls.length) return null;
  return (
    <ObjectCard title="Ekran görüntüleri">
      <ul className="flex flex-wrap gap-2">
        {urls.map((url, index) => (
          <li key={url}>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="border-border-subtle focus-visible:ring-ring block overflow-hidden rounded-sm border outline-hidden focus-visible:ring-2"
            >
              <img
                src={url}
                alt={`Ekran görüntüsü ${index + 1}, büyük aç`}
                className="h-40 w-auto max-w-full object-contain"
              />
            </a>
          </li>
        ))}
      </ul>
    </ObjectCard>
  );
}
