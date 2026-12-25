import { coreFetch } from './core';
import type { NewsCapabilities } from './news';
import type { WorkspaceCapabilities } from './workspaces';

/** A site whose CMS the person may edit: its Keycloak client, name and address (no trailing slash). */
export type EditableSite = {
  clientId: string;
  name: string;
  url: string;
};

/**
 * The part of core's "yeteneklerim" answer (GET /v1/users/me/capabilities)
 * the panel reads today. The admin BFF's useCapabilities (F7) takes this over.
 */
export type Capabilities = {
  editableSites?: EditableSite[];
  /**
   * The contract's roles the person holds (`event:manage`, `ticket:manage`, …),
   * each the same check core's own requests make (docs/authz-roles.md).
   */
  permissions?: string[];
  /**
   * core's decisions that name no Owner team (`user.write`, `user.readFull`,
   * `group.write`, …). A Privileged reader (DK) reads everything and gets
   * every write `false`.
   */
  can?: Record<string, boolean>;
  /** Decisions for a record of an Owner team the caller is in (`event.update`, `certificate.issue`, …). */
  teams?: Array<{ team: string; levels?: string[]; can?: Record<string, boolean> }>;
  /** Decisions for a record of an Owner team the caller is in no Group of. */
  otherTeams?: { can?: Record<string, boolean> };
  /** Decisions for a record without an Owner team. */
  noOwnerTeam?: { can?: Record<string, boolean> };
  /**
   * The Teams the person is a Leader of, read from Keycloak's current
   * membership; `[]` while core's team delegation is off. A hint for the
   * "Ekiplerim" menu: core decides every Group request.
   */
  managedTeams?: Array<{
    id: string;
    path: string;
    code: string;
    displayName?: { tr?: string; en?: string };
  }>;
  /**
   * The person's YK, DK and Team Leader memberships whose term expired while
   * they are still in the Group (core's management terms); `[]` while the
   * terms are off. A hint for the banner: the rights stay until removed.
   */
  expiredManagementMemberships?: Array<{
    termId: string;
    groupId: string;
    groupPath: string;
    role: string;
    endsAt: string | null;
    expiredAt: string | null;
  }>;
  /**
   * How many waiting access requests the person may decide, for the menu's badge; `0` for a
   * reader (DK). Absent while core's access requests are off, and from an older core. A hint
   * kept 30 seconds: the list corrects it.
   */
  pendingAccessRequests?: number;
  /**
   * The open access review the person answers in, and how many of its items wait for them. Null
   * when none is open, for a reader (DK) and while core's reviews are off. A hint: the page
   * corrects the count.
   */
  accessReview?: { id: string; closesAt: string; pendingItems: number } | null;
  /**
   * What core sends now, whatever an Event asks for: whether a scan queues
   * the door's welcome and receipt mails (ATTENDANCE_MAIL, SkyNotify, the
   * template keys), whether the day's summary goes (ATTENDANCE_SUMMARY_MAIL
   * too), and whether the access reviews are on, open or not. An older core
   * leaves out what it does not know.
   */
  features?: {
    attendanceWelcomeMail?: boolean;
    attendanceRecordedMail?: boolean;
    attendanceSummaryMail?: boolean;
    accessReviews?: boolean;
    /** Whether a review started now would be a trial that takes nobody out. */
    accessReviewsTrial?: boolean;
    /** Whether core copies one Competition into another Event. */
    competitionCopy?: boolean;
    /** Whether this core serves the club overview; `workspace.clubOverview` says who reads it. */
    clubOverview?: boolean;
    /** Whether this core serves the Teams' notices (TEAM_NOTICES). */
    teamNotices?: boolean;
  };
  /**
   * The Team workspace (TEAM_WORKSPACE): the switch, the workspaces the person is in or leads
   * with their role there, and whether they read the club overview. An older core leaves it out.
   */
  workspace?: WorkspaceCapabilities;
  /**
   * News (NEWS_WORKFLOW): the switch, the Teams whose News the person writes and leads, whether
   * they approve, manage and read every News, and the surfaces they may target. An older core
   * leaves it out.
   */
  news?: NewsCapabilities;
};

export const capabilitiesApi = {
  /** `fresh`: past the read kept a moment for the whole page (core-read-cache). */
  get: (fresh = false) =>
    coreFetch<Capabilities>('/v1/users/me/capabilities', fresh ? { cache: 'no-store' } : {}),
};
