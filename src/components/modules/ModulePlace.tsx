'use client';

import { notFound } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { useModuleHost } from '@/lib/modules/host';
import { reloadPage, useModuleParts } from '@/lib/modules/parts';
import { moduleAt, type PanelModule } from '@/lib/modules/registry';
import type { ShellAnswer } from '@/lib/shell-apps';
import { followShellApps, forgetShellApps, readShellApps } from '@/lib/use-shell-apps';
import { ModulePageFailed } from './ModuleStates';
import { useFocusAfterRetry, type FocusAfterRetry } from './use-focus-after-retry';

type Asked = PanelModule | 'asking' | 'missing' | 'unanswered';

/** An incomplete answer does not say that a module it leaves out is not there. */
function foundIn(answer: ShellAnswer | null, prefix: string): Exclude<Asked, 'asking'> {
  if (!answer) return 'unanswered';
  return moduleAt(answer.apps, prefix) ?? (answer.incomplete ? 'unanswered' : 'missing');
}

/**
 * The page of the module at `prefix`. `known` is what the server read from core; without it the
 * panel's own list is asked here. A prefix without a module is the panel's missing page, the same
 * for an address nobody has and for a module that is not this person's.
 */
export function ModulePlace({ prefix, known }: { prefix: string; known?: PanelModule }) {
  const host = useModuleHost();
  const [asked, setAsked] = useState<Asked>(known ?? 'asking');
  const [attempt, setAttempt] = useState(0);
  const focus = useFocusAfterRetry();
  const { place, ask, arrived } = focus;
  const { id } = host.user;

  useEffect(() => {
    if (known) return;
    let current = true;
    readShellApps(id).then((answer) => {
      if (current) setAsked(foundIn(answer, prefix));
    });
    return () => {
      current = false;
    };
  }, [known, id, prefix, attempt]);

  // Asked on with the sidebar, which stops at a whole answer: this read may have failed after one
  useEffect(() => {
    if (asked !== 'unanswered') return;
    return followShellApps(id, (answer) => {
      const found = foundIn(answer, prefix);
      if (found === 'unanswered') return;
      const show = () => setAsked(found);
      if (place.current?.contains(document.activeElement)) ask(show);
      else show();
    });
  }, [asked, id, prefix, place, ask]);

  const again = useCallback(() => {
    forgetShellApps();
    setAsked('asking');
    setAttempt((count) => count + 1);
  }, []);

  if (asked === 'missing') notFound();
  // A page that fits the screen (skylcn-ui's AppShellFill) takes the shell's height through here
  return (
    <div
      ref={place}
      tabIndex={-1}
      className="outline-hidden md:has-data-[slot=app-shell-fill]:h-full"
    >
      {asked === 'asking' ? (
        <PageSkeleton />
      ) : asked === 'unanswered' ? (
        <ModulePageFailed name="Sayfa" onRetry={() => ask(again)} onShown={arrived} />
      ) : (
        <OpenModule module={asked} prefix={prefix} focus={focus} />
      )}
    </div>
  );
}

function OpenModule({
  module,
  prefix,
  focus,
}: {
  module: PanelModule;
  prefix: string;
  focus: FocusAfterRetry;
}) {
  const host = useModuleHost();
  const parts = useModuleParts();
  const { id, name } = module;
  useLayoutEffect(() => host.open(prefix, name), [host, prefix, name]);

  if (parts === 'loading') return <PageSkeleton />;
  if (parts === 'failed') return <ModulePageFailed id={id} name={name} onRetry={reloadPage} />;
  return <parts.ModulePage module={module} prefix={prefix} host={host} focus={focus} />;
}
