import { coreFetch } from './core';
import type { TeamRef } from './workspaces';

/** A short text a Leader leaves for the people of a scope (core docs/team-workspace.md, "Notices"). */
export type TeamNotice = {
  id: string;
  teamId: string;
  /** Markdown, 1 to 1 000 characters: drawn by TaskText only. */
  body: string;
  pinnedUntil: string | null;
  /** Whether it is pinned now. */
  pinned: boolean;
  scope: string[];
  /** null once the writer's account is erased. */
  author: { userId: string; firstName: string; lastName: string } | null;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
  can: { edit: boolean };
};

/** A notice in İşlerim. */
export type WorkNotice = TeamNotice & { team: TeamRef };

export type NoticeInput = {
  body?: string;
  /** null takes the pin off. */
  pinnedUntil?: string | null;
  scope?: string[];
  /** false brings an archived one back; it goes alone. */
  archived?: false;
};

const notices = (groupId: string) => `/v1/workspaces/${encodeURIComponent(groupId)}/notices`;
const notice = (groupId: string, id: string) => `${notices(groupId)}/${encodeURIComponent(id)}`;
const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

export const noticesApi = {
  /** The pinned ones first, then the newest; `archived`: those alone. */
  list: (groupId: string, archived = false) =>
    coreFetch<TeamNotice[]>(`${notices(groupId)}${archived ? '?archived=true' : ''}`, {
      cache: 'no-store',
    }),
  create: (groupId: string, body: NoticeInput) =>
    coreFetch<TeamNotice>(notices(groupId), json('POST', body)),
  update: (groupId: string, id: string, body: NoticeInput) =>
    coreFetch<TeamNotice>(notice(groupId, id), json('PATCH', body)),
  archive: (groupId: string, id: string) => coreFetch<void>(notice(groupId, id), json('DELETE')),
};
