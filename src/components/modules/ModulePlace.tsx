'use client';

import { notFound } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { useModuleHost } from '@/lib/modules/host';
import { reloadPage, useModuleParts } from '@/lib/modules/parts';
import { moduleAt, type PanelModule } from '@/lib/modules/registry';
import { forgetShellApps, readShellApps } from '@/lib/use-shell-apps';
import { ModulePageFailed } from './ModuleStates';

type Asked = PanelModule | 'asking' | 'missing' | 'unanswered';

/**
 * The page of the module at `prefix`. `known` is what the server read from core; without it the
 * panel's own list is asked here. A prefix without a module is the panel's missing page, the same
 * for an address nobody has and for a module that is not this person's.
 */
export function ModulePlace({ prefix, known }: { prefix: string; known?: PanelModule }) {
  const host = useModuleHost();
  const [asked, setAsked] = useState<Asked>(known ?? 'asking');
  const [attempt, setAttempt] = useState(0);
  const { id } = host.user;

  useEffect(() => {
    if (known) return;
    let current = true;
    readShellApps(id).then((apps) => {
      if (current) setAsked(apps ? (moduleAt(apps, prefix) ?? 'missing') : 'unanswered');
    });
    return () => {
      current = false;
    };
  }, [known, id, prefix, attempt]);

  const again = useCallback(() => {
    forgetShellApps();
    setAsked('asking');
    setAttempt((count) => count + 1);
  }, []);

  if (asked === 'missing') notFound();
  if (asked === 'asking') return <PageSkeleton />;
  if (asked === 'unanswered') return <ModulePageFailed name="Sayfa" onRetry={again} />;
  return <OpenModule module={asked} prefix={prefix} />;
}

function OpenModule({ module, prefix }: { module: PanelModule; prefix: string }) {
  const host = useModuleHost();
  const parts = useModuleParts();
  const { name } = module;
  useLayoutEffect(() => host.open(prefix, name), [host, prefix, name]);

  if (parts === 'loading') return <PageSkeleton />;
  if (parts === 'failed') return <ModulePageFailed name={name} onRetry={reloadPage} />;
  return <parts.ModulePage module={module} prefix={prefix} host={host} />;
}
