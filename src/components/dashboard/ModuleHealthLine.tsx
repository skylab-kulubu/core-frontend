'use client';

import { StatusDot } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useState } from 'react';
import { bffFetch } from '@/lib/api/core';
import {
  MODULE_REPORTS_PATH,
  type ModuleErrorKind,
  type ModuleHealth,
  type ModuleHealthAnswer,
  type ModuleStage,
} from '@/lib/modules/telemetry';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useShellApps } from '@/lib/use-shell-apps';

const STAGE: Record<ModuleStage, string> = {
  menu: 'menü yüklenirken',
  app: 'sayfa yüklenirken',
  links: 'menü bağlantılarında',
  draw: 'sayfa çizilirken',
  module: 'modülün içinde',
};
const ERROR: Record<ModuleErrorKind, string> = {
  refused: 'kayıt reddedildi',
  timeout: 'zaman aşımı',
  script: 'dosya yüklenemedi',
  code: 'kod hatası',
  other: 'hata',
};

const time = (iso: string) =>
  new Date(iso).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

function summaryOf({ loads, failedLoads, errors, medianMs }: ModuleHealth): string {
  const percent = loads ? Math.round((failedLoads / loads) * 100) : 0;
  return [
    `${loads} yükleme`,
    failedLoads ? `${failedLoads} başarısız (%${percent})` : null,
    errors ? `${errors} hata` : null,
    medianMs === null
      ? null
      : `ortanca ${(medianMs / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sn`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * How the products' modules loaded in the last 24 hours, a line each, for ADMIN. Nothing while no
 * module has been opened, and nothing when it cannot be read: the overview does not wait on it.
 */
export function ModuleHealthLine({ userId }: { userId: string }) {
  const [health, setHealth] = useState<ModuleHealthAnswer | null>(null);
  const apps = useShellApps(userId);

  useEffect(() => {
    let current = true;
    bffFetch(MODULE_REPORTS_PATH, { cache: 'no-store' }, {})
      .then(async (answer) => (answer.ok ? ((await answer.json()) as ModuleHealthAnswer) : null))
      .then((read) => current && setHealth(read))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [userId]);

  if (!health?.modules?.length) return null;
  return (
    <section
      aria-label="Modüller"
      className={`border-border-subtle bg-card text-secondary-foreground flex flex-col gap-1.5 rounded-lg border px-4 py-2.5 ${TEXT_SECONDARY}`}
    >
      {health.modules.map((row) => {
        const { module, last } = row;
        return (
          <p key={module} className="flex min-w-0 items-baseline gap-2">
            <StatusDot tone={last ? 'warning' : 'success'} label={last ? 'Hata var' : 'Sorunsuz'} />
            <span className="min-w-0 tabular-nums">
              <span className="text-foreground font-medium">
                {apps?.find((app) => app.id === module)?.name ?? module}
              </span>{' '}
              modülü, {time(health.since)} sonrası: {summaryOf(row)}
              {last
                ? ` · Son hata ${time(last.at)}, ${STAGE[last.stage]}, ${ERROR[last.error]} (${last.version})`
                : null}
            </span>
          </p>
        );
      })}
    </section>
  );
}
