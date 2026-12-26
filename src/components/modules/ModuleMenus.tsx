'use client';

import type { ShellApp } from '@/lib/api/shell';
import { useModuleHost, type ModuleHost } from '@/lib/modules/host';
import { reloadPage, useModuleParts } from '@/lib/modules/parts';
import type { PanelModule } from '@/lib/modules/registry';
import { ModuleBoundary } from './ModuleBoundary';
import { ModuleMenuFailed, ModuleMenuLoading } from './ModuleStates';
import { useFocusAfterRetry } from './use-focus-after-retry';

/** The sections of the person's modules, after the panel's own; nothing for a person without one. */
export function ModuleMenus({ apps }: { apps: readonly ShellApp[] | null }) {
  const modules = (apps ?? []).flatMap((app) => app.module ?? []);
  return modules.length ? <Sections modules={modules} /> : null;
}

function Sections({ modules }: { modules: readonly PanelModule[] }) {
  const parts = useModuleParts();
  const host = useModuleHost();
  return modules.map((module) => (
    <Section key={module.id} module={module} parts={parts} host={host} />
  ));
}

function Section({
  module,
  parts,
  host,
}: {
  module: PanelModule;
  parts: ReturnType<typeof useModuleParts>;
  host: ModuleHost;
}) {
  const focus = useFocusAfterRetry();
  const { place, ask, arrived } = focus;
  const { id, name } = module;
  if (parts === 'loading') return <ModuleMenuLoading name={name} />;
  if (parts === 'failed') return <ModuleMenuFailed id={id} name={name} onRetry={reloadPage} />;
  return (
    <div ref={place} tabIndex={-1} className="outline-hidden">
      <ModuleBoundary
        module={module}
        fallback={(reset) => (
          <ModuleMenuFailed id={id} name={name} onRetry={() => ask(reset)} onShown={arrived} />
        )}
      >
        <parts.ModuleMenu module={module} host={host} focus={focus} />
      </ModuleBoundary>
    </div>
  );
}
