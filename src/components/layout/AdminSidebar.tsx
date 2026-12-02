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
import { clubConsoleLinks } from '@/lib/club-switcher';
import { isNavActive } from '@/lib/navigation/nav-active';
import { CONSOLE_DESCRIPTION, CONSOLE_ICON, groupIcon, navIcon } from '@/lib/navigation/nav-icons';
import {
  buildSidebarNavigation,
  consoleName,
  type SidebarNavigationContext,
  type SidebarNavItem,
} from '@/lib/navigation/sidebar-nav';
import type { UserDto } from '@/types/api';

function consoles() {
  return [
    ...clubConsoleLinks().map((app) => ({
      ...app,
      icon: CONSOLE_ICON[app.id],
      description: CONSOLE_DESCRIPTION[app.id],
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
        consoles={consoles()}
        current="admin"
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
      </SidebarContent>
    </>
  );
}
