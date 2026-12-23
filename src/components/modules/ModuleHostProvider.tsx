'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ModuleHostContext, OpenModuleContext, type ModuleHost } from '@/lib/modules/host';
import { launcherApps } from '@/lib/shell-apps';
import { useShellApps } from '@/lib/use-shell-apps';
import type { UserDto } from '@/types/api';

type Titles = Readonly<Record<string, string>>;

function withTitle(titles: Titles, prefix: string, title: string | null): Titles {
  const { [prefix]: held, ...others } = titles;
  if ((held ?? null) === title) return titles;
  return title === null ? others : { ...others, [prefix]: title };
}

/** Goes around the chrome: what its runtime modules get from the panel, and which one is open. */
export function ModuleHostProvider({ user, children }: { user: UserDto; children: ReactNode }) {
  const router = useRouter();
  const apps = useShellApps(user.id);
  const [place, setPlace] = useState<{ prefix: string; name: string } | null>(null);
  const [titles, setTitles] = useState<Titles>({});

  const setTitle = useCallback((prefix: string, title: string | null) => {
    setTitles((shown) => withTitle(shown, prefix, title));
  }, []);

  const { id } = user;
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username || '';
  const host = useMemo<ModuleHost>(
    () => ({
      user: { id, name },
      navigate: (href, { replace, scroll }) =>
        replace ? router.replace(href, { scroll }) : router.push(href, { scroll }),
      setTitle,
      open(prefix, label) {
        const opened = { prefix, name: label };
        setPlace(opened);
        // A name the module set after it was left
        setTitle(prefix, null);
        return () => setPlace((shown) => (shown === opened ? null : shown));
      },
      products: {},
    }),
    [id, name, router, setTitle],
  );

  useEffect(() => {
    for (const key of Object.keys(host.products)) delete host.products[key];
    for (const app of launcherApps(apps)) host.products[app.id] = app.url;
  }, [apps, host]);

  const title = place ? (titles[place.prefix] ?? null) : null;
  const open = useMemo(() => (place ? { ...place, title } : null), [place, title]);

  return (
    <ModuleHostContext.Provider value={host}>
      <OpenModuleContext.Provider value={open}>{children}</OpenModuleContext.Provider>
    </ModuleHostContext.Provider>
  );
}
