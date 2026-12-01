'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useCapabilities } from '@/lib/capabilities-context';
import { ticketsApi } from '@/lib/api/tickets';
import type { SidebarNavigationContext } from '@/lib/navigation/sidebar-nav';
import { showsManagementTerms } from '@/lib/management-terms';
import { siteEditLinks } from '@/lib/site-edit-links';
import type { UserDto } from '@/types/api';

/**
 * What the navigation needs beyond the user's groups: whether they staff any
 * door, which sites they may edit, and core's decisions for the menu links
 * that follow no group rule.
 */
export function useNavigationContext(user: UserDto): SidebarNavigationContext {
  // null until core's door list answers
  const [doorEventIds, setDoorEventIds] = useState<string[] | null>(null);
  // core's editableSites, from the chrome's one capabilities read; a failed read
  // shows no site (the CMS decides edits anyway)
  const capabilities = useCapabilities();
  const editableSites =
    capabilities.status === 'ready' ? capabilities.data.editableSites : undefined;
  const editSites = useMemo(() => siteEditLinks(editableSites), [editableSites]);
  // Uygulamalar only once core says the app assignments are on and readable
  const appsVisible =
    capabilities.status === 'ready' && capabilities.data.can?.['apps.read'] === true;
  // KVKK başvuruları only once core says the register is the person's (ADMIN, YK)
  const subjectRequestsVisible =
    capabilities.status === 'ready' && capabilities.data.can?.['subjectRequest.manage'] === true;
  // Harita bölgeleri only once core says the person holds media:manage (ADMIN, YK)
  const mapRegionsVisible =
    capabilities.status === 'ready' && capabilities.data.can?.['media.delete'] === true;
  // Dönem devri only once core says the person reads Groups or leads a Team
  const managementTermsVisible = showsManagementTerms(capabilities);
  // Ekiplerim only once core names a Team the person leads (delegation on)
  const managedTeamsVisible =
    capabilities.status === 'ready' && (capabilities.data.managedTeams?.length ?? 0) > 0;
  const settled = doorEventIds !== null && capabilities.status !== 'loading';

  useEffect(() => {
    let cancelled = false;
    ticketsApi
      .listDoorEvents()
      .then((events) => {
        if (!cancelled) setDoorEventIds(events.map((event) => event.id));
      })
      .catch(() => {
        if (!cancelled) setDoorEventIds((shown) => shown ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [user.groups, user.id]);

  const hasDoorAssignment = (doorEventIds?.length ?? 0) > 0;
  return useMemo(
    () => ({
      hasDoorAssignment,
      appsVisible,
      managedTeamsVisible,
      managementTermsVisible,
      subjectRequestsVisible,
      mapRegionsVisible,
      editSites,
      settled,
    }),
    [
      hasDoorAssignment,
      appsVisible,
      managedTeamsVisible,
      managementTermsVisible,
      subjectRequestsVisible,
      mapRegionsVisible,
      editSites,
      settled,
    ],
  );
}

const ChromeNavigation = createContext<SidebarNavigationContext | null>(null);

/** Hands the chrome's navigation facts to its pages, so they read the menu the sidebar shows. */
export const ChromeNavigationProvider = ChromeNavigation.Provider;

/** Outside the chrome (a page drawn alone) there are no facts beyond the groups to wait for. */
const ALONE: SidebarNavigationContext = { settled: true };

/** The chrome's navigation facts, such as where Özet sends a person whose menu has no Özet. */
export function useChromeNavigation(): SidebarNavigationContext {
  return useContext(ChromeNavigation) ?? ALONE;
}
