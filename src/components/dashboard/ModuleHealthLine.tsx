'use client';

import { StatusDot } from '@skylab-kulubu/skylcn-ui';
import { ChevronRight } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { bffFetch } from '@/lib/api/core';
import {
  MODULE_REPORTS_PATH,
  type ModuleErrorKind,
  type ModuleHealth,
  type ModuleHealthAnswer,
  type ModuleStage,
} from '@/lib/modules/telemetry';
import { possessiveEnding } from '@/lib/text/turkish-number';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useShellApps } from '@/lib/use-shell-apps';

const STAGE: Record<ModuleStage, string> = {
  menu: 'menü yüklenirken',
  app: 'sayfa yüklenirken',
  links: 'menü bağlantıları alınırken',
  draw: 'sayfa çizilirken',
  module: 'modül kullanılırken',
};
const ERROR: Record<ModuleErrorKind, string> = {
  refused: 'kayıt reddedildi',
  timeout: 'zaman aşımı',
  script: 'dosya yüklenemedi',
  code: 'kod hatası',
  other: 'hata',
};

const DATE = { day: 'numeric', month: 'long' } as const;

/** The hour alone for today, the day with it otherwise. */
function when(iso: string): string {
  const at = new Date(iso);
  const hour = at.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (at.toDateString() === new Date().toDateString()) return hour;
  return `${at.toLocaleDateString('tr-TR', DATE)} ${hour}`;
}

/** "21 yüklemenin 1'inde": the possessive ending, then the locative that follows its vowel. */
function among(count: number, total: number): string {
  const ending = possessiveEnding(count);
  return `${total} yüklemenin ${count}'${ending}${/[ıu]$/.test(ending) ? 'nda' : 'nde'}`;
}

/** What went wrong, in one sentence; the rest is under it. */
const problemOf = ({ loads, failedLoads, errors }: ModuleHealth) =>
  failedLoads ? `${among(failedLoads, loads)} açılmadı.` : `çalışırken ${errors} kez hata verdi.`;

function detailsOf({ loads, failedLoads, errors, medianMs, last }: ModuleHealth, since: string) {
  return [
    ['Yükleme', `${loads}, ${failedLoads} başarısız`],
    ['Çalışırken hata', `${errors}`],
    ...(medianMs === null
      ? []
      : [
          [
            'Açılma süresi',
            `genelde ${(medianMs / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sn`,
          ],
        ]),
    ...(last
      ? [
          ['Son hata', `${ERROR[last.error]}, ${STAGE[last.stage]}`],
          ['Sürüm', last.version === 'unknown' ? 'bilinmiyor' : last.version],
        ]
      : []),
    ['Sayım başlangıcı', when(since)],
  ];
}

/**
 * For ADMIN: the products' modules that did not load or broke in the last 24 hours, a sentence
 * each that opens to its numbers. Nothing while all is well or when it cannot be read.
 */
export function ModuleHealthLine({ userId }: { userId: string }) {
  const [health, setHealth] = useState<ModuleHealthAnswer | null>(null);
  const apps = useShellApps(userId);

  useEffect(() => {
    let current = true;
    bffFetch(MODULE_REPORTS_PATH, { cache: 'no-store' }, {})
      .then(async (answer) => {
        // Read whatever came: an unread body keeps the request open
        const body: unknown = await answer.json();
        return answer.ok ? (body as ModuleHealthAnswer) : null;
      })
      .then((read) => current && setHealth(read))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [userId]);

  const broken = health?.modules.filter(({ last }) => last) ?? [];
  if (!health || !broken.length) return null;
  return (
    <section aria-label="Modüller" className="flex flex-col gap-2">
      {broken.map((row) => (
        <details
          key={row.module}
          className={`border-border-subtle bg-card text-secondary-foreground group rounded-lg border [&_summary::-webkit-details-marker]:hidden ${TEXT_SECONDARY}`}
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 select-none">
            <StatusDot tone="warning" label="Sorun var" />
            <span className="min-w-0 flex-1 tabular-nums">
              <span className="text-foreground font-medium">
                {apps?.find((app) => app.id === row.module)?.name ?? row.module}
              </span>{' '}
              modülü {problemOf(row)} Son hata {when(row.last!.at)}.
            </span>
            <ChevronRight
              className="text-subtle-foreground size-4 shrink-0 transition-transform group-open:rotate-90"
              aria-hidden
            />
          </summary>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 px-4 pb-3 tabular-nums">
            {detailsOf(row, health.since).map(([name, value]) => (
              <Fragment key={name}>
                <dt className="text-muted-foreground">{name}</dt>
                <dd className="min-w-0">{value}</dd>
              </Fragment>
            ))}
          </dl>
        </details>
      ))}
    </section>
  );
}
