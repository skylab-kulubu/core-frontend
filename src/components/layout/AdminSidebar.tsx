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
import { ModuleMenuSlot } from '@/components/layout/ModuleMenuSlot';
import type { ShellApp } from '@/lib/api/shell';
import { isNavActive } from '@/lib/navigation/nav-active';
import { CONSOLE_DESCRIPTION, consoleIcon, groupIcon, navIcon } from '@/lib/navigation/nav-icons';
import {
  buildSidebarNavigation,
  consoleName,
  type SidebarNavigationContext,
  type SidebarNavItem,
} from '@/lib/navigation/sidebar-nav';
import { launcherApps, SELF_APP_ID } from '@/lib/shell-apps';
import { useShellApps } from '@/lib/use-shell-apps';
import type { UserDto } from '@/types/api';

/**
 * The brand's switcher: the apps core lists for the person (null: the consoles of before, see
 * shell-apps.ts), then the playground. None when only the panel is left: the brand is then plain.
 */
function consoles(apps: ShellApp[] | null) {
  const rows = [
    ...launcherApps(apps).map((app) => ({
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
 * The sidebar as Forms draws its own (Kaan, 2026-12-01: one design language): the club's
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
  const search = useSearchParams().toString();
  const sections = buildSidebarNavigation(user, navigationContext);
  const active = (link: SidebarNavItem) =>
    [link.href, ...(link.also ?? [])].some((href) => isNavActive(pathname, search, href));

  const item = (link: SidebarNavItem) => (
    <SidebarItem
      key={link.href}
      href={link.href}
      label={link.label}
      icon={navIcon(link.href)}
      active={active(link)}
    />
  );

  // The account, the theme and the sites the person edits are in the top bar's account menu
  return (
    <>
      <SidebarBrand
        eyebrow="SKY LAB"
        name={consoleName(user, navigationContext)}
        consoles={consoles(apps)}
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
        {/* DENEME (ADR 0108): a product's section, loaded at runtime from its own build */}
        <ModuleMenuSlot />
      </SidebarContent>
    </>
  );
}
