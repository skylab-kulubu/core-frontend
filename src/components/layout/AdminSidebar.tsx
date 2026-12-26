'use client';

import {
  SidebarBrand,
  SidebarContent,
  SidebarGroup,
  SidebarItem,
  SidebarSection,
} from '@skylab-kulubu/skylcn-ui';
import { FlaskConical } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { ModuleMenus } from '@/components/modules/ModuleMenus';
import type { ShellApp } from '@/lib/api/shell';
import { isNavActive } from '@/lib/navigation/nav-active';
import { CONSOLE_DESCRIPTION, consoleIcon, groupIcon, navIcon } from '@/lib/navigation/nav-icons';
import {
  buildSidebarNavigation,
  consoleName,
  type SidebarNavigationContext,
  type SidebarNavItem,
} from '@/lib/navigation/sidebar-nav';
import { useFailedModules } from '@/lib/modules/failed';
import { launcherApps, SELF_APP_ID } from '@/lib/shell-apps';
import { useShellApps } from '@/lib/use-shell-apps';
import type { UserDto } from '@/types/api';

/**
 * The brand's switcher: the apps core lists for the person (null: the consoles of before, see
 * shell-apps.ts), then the playground. None when only the panel is left: the brand is then plain.
 * An app whose module is in the menu is there alone, its own site not beside it; the site is back
 * while the module is one the panel refuses or could not load (`failed`).
 */
function consoles(apps: ShellApp[] | null, failed: ReadonlySet<string>) {
  const elsewhere = launcherApps(apps).filter(
    ({ id, module }) => !module || module.refused || failed.has(id),
  );
  const rows = [
    ...elsewhere.map((app) => ({
      id: app.id,
      label: app.name,
      href: app.url,
      description: app.description,
      icon: consoleIcon(app.icon),
    })),
    // The skylcn-ui playground, only when the image is built with it
    // (NEXT_PUBLIC_INCLUDE_PLAYGROUND=true, see the Dockerfile)
    ...(process.env.NEXT_PUBLIC_INCLUDE_PLAYGROUND === 'true'
      ? [
          {
            id: 'playground',
            label: 'Playground',
            href: '/playground',
            icon: FlaskConical,
            description: CONSOLE_DESCRIPTION.playground,
          },
        ]
      : []),
  ];
  return rows.length > 1 ? rows : undefined;
}

/**
 * The sidebar as Forms draws its own (one design language): the club's
 * name small over the console's, the day's work on top, Kulüp yönetimi under its title,
 * and the technical Ayarlar closed at the foot.
 */
export function AdminSidebar({
  user,
  navigationContext,
}: {
  user: UserDto;
  navigationContext: SidebarNavigationContext;
}) {
  const pathname = usePathname();
  const apps = useShellApps(user.id);
  const failed = useFailedModules();
  const search = useSearchParams().toString();
  const sections = buildSidebarNavigation(user, navigationContext);
  // The longest address on this page: on /my-teams/requests its own item, not Ekibim too
  const matched = (link: SidebarNavItem) =>
    Math.max(
      0,
      ...[link.href, ...(link.also ?? [])]
        .filter((href) => isNavActive(pathname, search, href))
        .map((href) => href.length),
    );
  const closest = Math.max(0, ...sections.flatMap((section) => section.links).map(matched));
  const active = (link: SidebarNavItem) => closest > 0 && matched(link) === closest;

  const row = (link: SidebarNavItem) => (
    <SidebarItem
      key={link.href}
      href={link.href}
      label={link.label}
      icon={navIcon(link.href)}
      active={active(link)}
      badge={
        link.waiting ? (
          <>
            <span className="sr-only">, </span>
            {link.waiting}
            <span className="sr-only"> bekleyen</span>
          </>
        ) : undefined
      }
    />
  );

  // A long name beside a count goes on to a second line; on the icon rail it takes none
  const item = (link: SidebarNavItem) =>
    link.waiting ? (
      <div
        key={link.href}
        className="contents [&_.truncate]:whitespace-normal group-data-collapsed/sidebar:[&_.truncate]:whitespace-nowrap"
      >
        {row(link)}
      </div>
    ) : (
      row(link)
    );

  // The account, the theme and the sites the person edits are in the top bar's account menu
  return (
    <>
      <SidebarBrand
        eyebrow="SKY LAB"
        name={consoleName(user, navigationContext)}
        consoles={consoles(apps, failed)}
        current={SELF_APP_ID}
      />
      <SidebarContent>
        {sections.map((section) =>
          section.collapsible && section.label ? (
            <SidebarSection key={section.id}>
              <SidebarGroup
                label={section.label}
                icon={groupIcon(section.id)}
                active={section.links.some(active)}
                // Opens on one of its pages, or when the reader left it open
                storageKey={`skylab.admin.nav-group.${section.id}`}
              >
                {section.links.map(item)}
              </SidebarGroup>
            </SidebarSection>
          ) : (
            <SidebarSection key={section.id} label={section.label}>
              {section.links.map(item)}
            </SidebarSection>
          ),
        )}
        <ModuleMenus apps={apps} />
      </SidebarContent>
    </>
  );
}
