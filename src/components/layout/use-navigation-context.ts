'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useYearSeen } from '@/components/news/use-news-summary';
import { useCapabilities } from '@/lib/capabilities-context';
import { ticketsApi } from '@/lib/api/tickets';
import { competitionsApi } from '@/lib/api/competitions';
import { showsEvents, type SidebarNavigationContext } from '@/lib/navigation/sidebar-nav';
import { pendingRequestCount, showsAccessRequests } from '@/lib/access-requests';
import { pendingReviewCount, showsAccessReviews } from '@/lib/access-reviews';
import { managesEvents } from '@/lib/managed-events';
import { showsManagementTerms } from '@/lib/management-terms';
import { PROBLEM_REPORTS_CHANGED, readProblemReports } from '@/lib/problem-reports';
import {
  newsCapabilities,
  readsYear,
  showsHealth,
  showsNews,
  showsQueue,
  showsSites,
} from '@/lib/news-ui';
import { knowsSeries, worksWithSeries } from '@/lib/series-view';
import { siteEditLinks } from '@/lib/site-edit-links';
import { readsClubOverview, workspaceTeams } from '@/lib/team-workspace';
import type { UserDto } from '@/types/api';

/**
 * What the navigation needs beyond the user's groups: whether they staff any
 * door or Competition or may edit an event, which sites they may edit, and
 * core's decisions for the menu links that follow no group rule.
 */
export function useNavigationContext(user: UserDto): SidebarNavigationContext {
  // null until core's door list answers; a failed read is kept apart from an empty list
  const [doors, setDoors] = useState<{ ids: string[]; failed: boolean } | null>(null);
  // Whether they are staff of a Competition, or may edit an event no group of theirs names: asked
  // only for whom the menu has no Etkinlikler yet
  const asksEvents = !showsEvents(user);
  const [staffed, setStaffed] = useState<{ any: boolean; failed: boolean } | null>(null);
  const [managed, setManaged] = useState<{ any: boolean; failed: boolean } | null>(null);
  // core's editableSites, from the chrome's one capabilities read; a failed read
  // shows no site (the CMS decides edits anyway)
  const capabilities = useCapabilities();
  const editableSites =
    capabilities.status === 'ready' ? capabilities.data.editableSites : undefined;
  const editSites = useMemo(() => siteEditLinks(editableSites), [editableSites]);
  // Uygulamalar only once core says the app assignments are on and readable
  const appsVisible =
    capabilities.status === 'ready' && capabilities.data.can?.['apps.read'] === true;
  // Üyelik only once core says the club memberships are on and readable
  const membershipsVisible =
    capabilities.status === 'ready' && capabilities.data.can?.['membership.read'] === true;
  // KVKK başvuruları only once core says the register is the person's (ADMIN, YK)
  const subjectRequestsVisible =
    capabilities.status === 'ready' && capabilities.data.can?.['subjectRequest.manage'] === true;
  // Sorun bildirimleri only once core says the reports are on and the person reads them
  const problemReportsVisible =
    capabilities.status === 'ready' && capabilities.data.can?.['problemReport.read'] === true;
  // How many are open: core's capabilities carry no count, so the list gives it
  const [openReports, setOpenReports] = useState<number | undefined>(undefined);
  // Harita bölgeleri only once core says the person holds media:manage (ADMIN, YK)
  const mapRegionsVisible =
    capabilities.status === 'ready' && capabilities.data.can?.['media.delete'] === true;
  // Seriler only over a core that has them, for who works with Competitions (or is Privileged)
  const seriesKnown = knowsSeries(capabilities);
  const seriesVisible = worksWithSeries(capabilities);
  // Haberler ve duyurular only once core says the switch is on and the person has News to do
  const newsVisible = showsNews(newsCapabilities(capabilities));
  // Onay bekleyenler, Sitemiz and Yayın durumu: who decides or reads them (Ctrl+K)
  const newsQueueVisible = showsQueue(newsCapabilities(capabilities));
  const newsSitesVisible = showsSites(newsCapabilities(capabilities));
  const newsHealthVisible = showsHealth(newsCapabilities(capabilities));
  // Their Sonuçlar as the area's tab has it: once core answered a year's
  const yearSeen = useYearSeen();
  const newsYearVisible = readsYear(newsCapabilities(capabilities)) && yearSeen;
  // Dönem devri only once core says the person reads Groups or leads a Team
  const managementTermsVisible = showsManagementTerms(capabilities);
  // Katılma talepleri only while core's access requests are on, for whoever may decide or read them
  const accessRequestsVisible = showsAccessRequests(capabilities);
  const accessRequestsWaiting = pendingRequestCount(capabilities);
  // Erişim gözden geçirme only while core's reviews are on, for whoever answers or reads them
  const accessReviewsVisible = showsAccessReviews(capabilities);
  const accessReviewsWaiting = pendingReviewCount(capabilities);
  // Ekiplerim only once core names a Team the person leads (delegation on)
  const managedTeamsVisible =
    capabilities.status === 'ready' && (capabilities.data.managedTeams?.length ?? 0) > 0;
  // İşlerim (and Ekibim for a member) only once core names a Team workspace of theirs
  const workspaceVisible = workspaceTeams(capabilities).length > 0;
  // Ekip panosu only once core says the person reads every Team's figures (ADMIN, YK, DK)
  const clubOverviewVisible = readsClubOverview(capabilities);
  const settled =
    doors !== null &&
    (!asksEvents || (staffed !== null && managed !== null)) &&
    capabilities.status !== 'loading';
  const failed =
    doors?.failed === true ||
    (asksEvents && (staffed?.failed === true || managed?.failed === true)) ||
    capabilities.status === 'failed';

  useEffect(() => {
    let cancelled = false;
    ticketsApi
      .listDoorEvents()
      .then((events) => {
        if (!cancelled) setDoors({ ids: events.map((event) => event.id), failed: false });
      })
      .catch(() => {
        // A list read before stays; with none, the menu may lack Kapı (not "no doors")
        if (!cancelled)
          setDoors((shown) => (shown && !shown.failed ? shown : { ids: [], failed: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [user.groups, user.id]);

  useEffect(() => {
    if (!asksEvents) return;
    let cancelled = false;
    competitionsApi
      .mineStaff()
      .then((rows) => {
        if (!cancelled) setStaffed({ any: rows.length > 0, failed: false });
      })
      .catch(() => {
        if (!cancelled)
          setStaffed((shown) => (shown && !shown.failed ? shown : { any: false, failed: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [asksEvents, user.id]);

  useEffect(() => {
    if (!asksEvents) return;
    let cancelled = false;
    managesEvents(user.id)
      .then((any) => {
        if (!cancelled) setManaged({ any, failed: false });
      })
      .catch(() => {
        if (!cancelled)
          setManaged((shown) => (shown && !shown.failed ? shown : { any: false, failed: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [asksEvents, user.id]);

  useEffect(() => {
    if (!problemReportsVisible) return;
    let cancelled = false;
    const count = () => {
      readProblemReports('open').then(
        ({ rows }) => {
          if (!cancelled) setOpenReports(rows.length);
        },
        // The page itself says what could not be read
        () => undefined,
      );
    };
    const changed = (event: Event) => {
      const open: unknown = event instanceof CustomEvent ? event.detail : undefined;
      if (typeof open === 'number') setOpenReports(open);
      else count();
    };
    count();
    window.addEventListener(PROBLEM_REPORTS_CHANGED, changed);
    return () => {
      cancelled = true;
      window.removeEventListener(PROBLEM_REPORTS_CHANGED, changed);
    };
  }, [problemReportsVisible, user.id]);
  const openProblemReports = problemReportsVisible ? openReports : undefined;

  const hasStaffedCompetition = asksEvents && staffed?.any === true;
  const hasManagedEvent = asksEvents && managed?.any === true;
  const hasDoorAssignment = (doors?.ids.length ?? 0) > 0;
  return useMemo(
    () => ({
      hasDoorAssignment,
      hasStaffedCompetition,
      hasManagedEvent,
      appsVisible,
      membershipsVisible,
      managedTeamsVisible,
      workspaceVisible,
      accessRequestsVisible,
      accessRequestsWaiting,
      accessReviewsVisible,
      accessReviewsWaiting,
      clubOverviewVisible,
      managementTermsVisible,
      subjectRequestsVisible,
      problemReportsVisible,
      openProblemReports,
      mapRegionsVisible,
      seriesKnown,
      seriesVisible,
      newsVisible,
      newsQueueVisible,
      newsSitesVisible,
      newsHealthVisible,
      newsYearVisible,
      editSites,
      settled,
      failed,
    }),
    [
      hasDoorAssignment,
      hasStaffedCompetition,
      hasManagedEvent,
      appsVisible,
      membershipsVisible,
      managedTeamsVisible,
      workspaceVisible,
      accessRequestsVisible,
      accessRequestsWaiting,
      accessReviewsVisible,
      accessReviewsWaiting,
      clubOverviewVisible,
      managementTermsVisible,
      subjectRequestsVisible,
      problemReportsVisible,
      openProblemReports,
      mapRegionsVisible,
      seriesKnown,
      seriesVisible,
      newsVisible,
      newsQueueVisible,
      newsSitesVisible,
      newsHealthVisible,
      newsYearVisible,
      editSites,
      settled,
      failed,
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
