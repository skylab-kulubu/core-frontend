'use client';

import type { ShellApp } from '@/lib/api/shell';
import { useModuleHost } from '@/lib/modules/host';
import { reloadPage, useModuleParts } from '@/lib/modules/parts';
import type { PanelModule } from '@/lib/modules/registry';
import { ModuleBoundary } from './ModuleBoundary';
import { ModuleMenuFailed, ModuleMenuLoading } from './ModuleStates';

/** The sections of the person's modules, after the panel's own; nothing for a person without one. */
export function ModuleMenus({ apps }: { apps: readonly ShellApp[] | null }) {
  const modules = (apps ?? []).flatMap((app) => app.module ?? []);
  return modules.length ? <Sections modules={modules} /> : null;
}

function Sections({ modules }: { modules: readonly PanelModule[] }) {
  const parts = useModuleParts();
  const host = useModuleHost();
  return modules.map((module) => {
    const { id, name } = module;
    if (parts === 'loading') return <ModuleMenuLoading key={id} name={name} />;
    if (parts === 'failed') return <ModuleMenuFailed key={id} name={name} onRetry={reloadPage} />;
    return (
      <ModuleBoundary
        key={id}
        module={module}
        fallback={(reset) => <ModuleMenuFailed name={name} onRetry={reset} />}
      >
        <parts.ModuleMenu module={module} host={host} />
      </ModuleBoundary>
    );
  });
}
