'use client';

import { Button, SidebarSection, Skeleton } from '@skylab-kulubu/skylcn-ui';
import { CircleAlert, RotateCw } from 'lucide-react';
import { StateCard } from '@/components/chrome/StateCard';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';

/** A module's section of the sidebar while its links are on their way. */
export function ModuleMenuLoading({ name }: { name: string }) {
  return (
    <SidebarSection label={name}>
      <div aria-busy="true" className="flex flex-col gap-1">
        <span className="sr-only">{name} yükleniyor</span>
        {['w-24', 'w-32', 'w-20'].map((width) => (
          <div key={width} className="flex h-9 items-center gap-3 px-2.5">
            <Skeleton className="size-5 shrink-0 rounded-md" />
            <Skeleton className={`h-3 ${width}`} />
          </div>
        ))}
      </div>
    </SidebarSection>
  );
}

/** A module's section that did not load; the row asks again. Its icon stays on the icon rail. */
export function ModuleMenuFailed({ name, onRetry }: { name: string; onRetry: () => void }) {
  return (
    <SidebarSection label={name}>
      <div role="status">
        <button
          type="button"
          onClick={onRetry}
          title={`${name}: yeniden dene`}
          data-sidebar-row=""
          className="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring flex w-full items-center gap-3 overflow-hidden rounded-md px-2.5 py-2 text-left text-sm outline-hidden focus-visible:ring-2 pointer-coarse:py-2.5"
        >
          <RotateCw className="size-5 shrink-0" strokeWidth={1.75} aria-hidden />
          <span className="truncate text-[13px] transition-opacity group-data-collapsed/sidebar:opacity-0">
            <span className="sr-only">{name}: </span>
            Yüklenemedi · Yeniden dene
          </span>
        </button>
      </div>
    </SidebarSection>
  );
}

/** A module's page that did not load or broke, in the page's place. */
export function ModulePageFailed({ name, onRetry }: { name: string; onRetry: () => void }) {
  return (
    <div role="alert">
      <StateCard title={`${name} yüklenemedi`} Icon={CircleAlert} tone="danger">
        <Button className={BUTTON_TEXT} size="sm" variant="outline" onClick={onRetry}>
          <RotateCw className="size-4" aria-hidden />
          Yeniden dene
        </Button>
      </StateCard>
    </div>
  );
}
