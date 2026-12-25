'use client';

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  cn,
} from '@skylab-kulubu/skylcn-ui';
import type { LucideIcon } from 'lucide-react';
import { MoreHorizontal, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { clearCoreReads } from '@/lib/api/core-read-cache';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';

/**
 * The row of written commands under an object page's top band (the admin centre's command bar):
 * the object's actions by name, scrolling sideways on a phone instead of hiding behind a menu.
 * A named group, not a toolbar: each command is its own Tab stop (no arrow-key roving).
 */
export function CommandBar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="border-border-subtle scrollbar-hidden -mx-1 flex items-center gap-1 overflow-x-auto border-b px-1 pb-2"
    >
      {children}
    </div>
  );
}

/** One command: an icon and its name, as a link or a button; `primary` for the one to do now. */
export function Command({
  icon: Icon,
  label,
  href,
  onClick,
  disabled,
  primary,
  title,
  busy,
}: {
  icon: LucideIcon;
  label: string;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  primary?: boolean;
  title?: string;
  /** What it does is running: its icon turns. */
  busy?: boolean;
}) {
  return (
    <Button
      variant={primary ? 'primary' : 'ghost'}
      size="sm"
      className={cn(BUTTON_TEXT, 'shrink-0')}
      disabled={disabled}
      title={title}
      aria-busy={busy || undefined}
      onClick={onClick}
      render={href ? <Link href={href} /> : undefined}
    >
      <Icon aria-hidden className={busy ? 'motion-safe:animate-spin' : undefined} />
      {label}
    </Button>
  );
}

/**
 * "Yenile": `onClick` reads the page again, and from core: the answers kept from the last half
 * minute (core-read-cache.ts) go first, else someone else's change would not be there yet.
 */
export function RefreshCommand({ onClick }: { onClick: () => void }) {
  return (
    <Command
      icon={RefreshCw}
      label="Yenile"
      onClick={() => {
        clearCoreReads();
        onClick();
      }}
    />
  );
}

/** The commands used less often, as menu items behind "Diğer". */
export function CommandMenu({
  items,
  label = 'Diğer',
  name = 'Diğer eylemler',
  busy,
}: {
  items: ReactNode[];
  label?: string;
  /** The button's name for screen readers; it starts with the written label. */
  name?: string;
  /** What a command of the closed menu is doing now ("Yenileniyor…"): its button turns. */
  busy?: string;
}) {
  if (!items.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={name}
            aria-busy={busy ? true : undefined}
            title={busy}
            className={cn(BUTTON_TEXT, 'shrink-0')}
          >
            {busy ? (
              <RefreshCw aria-hidden className="motion-safe:animate-spin" />
            ) : (
              <MoreHorizontal aria-hidden />
            )}
            {label}
          </Button>
        }
      />
      <DropdownMenuContent align="end">{items}</DropdownMenuContent>
    </DropdownMenu>
  );
}
