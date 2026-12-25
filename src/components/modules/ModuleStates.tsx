'use client';

import { Button, SidebarSection, Skeleton } from '@skylab-kulubu/skylcn-ui';
import { CircleAlert, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { StateCard } from '@/components/chrome/StateCard';
import { useModuleFailed } from '@/lib/modules/failed';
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

type Failed = {
  /** The module's app id; none when it is not known which module it is. */
  id?: string;
  name: string;
  onRetry: () => void | Promise<unknown>;
  /** Called once it is on screen, with its button (use-focus-after-retry.ts). */
  onShown?: (button: HTMLButtonElement | null) => void;
};

/** A module's section that did not load; the row asks again. Its icon stays on the icon rail. */
export function ModuleMenuFailed({ id, name, onRetry, onShown }: Failed) {
  const button = useRef<HTMLButtonElement>(null);
  useModuleFailed(id);
  useEffect(() => onShown?.(button.current), [onShown]);
  return (
    <SidebarSection label={name}>
      <div role="status">
        <button
          ref={button}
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

/** A module's page that did not load or broke, in the page's place; its title is the page's h1. */
export function ModulePageFailed({ id, name, onRetry, onShown }: Failed) {
  const button = useRef<HTMLButtonElement>(null);
  useModuleFailed(id);
  const [retrying, setRetrying] = useState(false);
  useEffect(() => onShown?.(button.current), [onShown]);
  return (
    <div role="alert">
      <StateCard title={`${name} yüklenemedi`} Icon={CircleAlert} tone="danger" level={1}>
        <Button
          ref={button}
          className={BUTTON_TEXT}
          size="sm"
          variant="outline"
          pending={retrying}
          // The keyboard stays on it meanwhile
          focusableWhenDisabled
          onClick={async () => {
            setRetrying(true);
            try {
              await onRetry();
            } finally {
              setRetrying(false);
            }
          }}
        >
          <RotateCw className="size-4" aria-hidden />
          Yeniden dene
        </Button>
      </StateCard>
    </div>
  );
}
