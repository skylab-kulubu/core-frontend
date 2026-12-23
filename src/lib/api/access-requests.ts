import { coreFetch } from './core';

/** A person's waiting request to join a Team, as whoever decides reads it. */
export type AccessRequest = {
  id: string;
  groupId: string;
  /** "WEBLAB · Web Geliştirme" */
  teamName: string;
  requester: {
    name: string;
    /** Masked: a***@example.com. */
    email: string;
    ytuLinked: boolean;
  };
  /** The person's own words, at most 500 characters. */
  justification?: string;
  createdAt: string;
  /** The end of its last day in Istanbul. */
  expiresAt: string;
  /** False for a Privileged reader (DK) and on the reader's own request. */
  canDecide: boolean;
};

export type AccessDecision = 'approve' | 'deny';

const BASE = '/v1/access-requests';

/**
 * core serves these only with ACCESS_REQUESTS on (404 otherwise). A Leader is listed the
 * requests of the Teams they manage, a Privileged writer or reader all of them, newest first.
 */
export const accessRequestsApi = {
  pending: () => coreFetch<AccessRequest[]>(`${BASE}?status=pending`),
  /** The same decision again answers as the first did. */
  decide: (id: string, decision: AccessDecision) =>
    coreFetch<{ id: string; status: string }>(`${BASE}/${encodeURIComponent(id)}/${decision}`, {
      method: 'POST',
    }),
};
