import { coreFetch } from './core';

export type MembershipYearState = 'upcoming' | 'current' | 'past';

/** A year of club membership: a Season with its two days (YYYY-MM-DD, Istanbul) and its fee. */
export type MembershipYear = {
  seasonId: string;
  /** "2026–2027", or "2027" for a year inside one calendar year. */
  label: string;
  startsOn: string;
  endsOn: string;
  feeKurus: number;
  /** How to pay, shown to members. */
  paymentNote?: string;
  state: MembershipYearState;
};

/** An account that took a payment, recorded or cancelled one; left out once it is erased. */
export type MembershipActor = { id: string; name: string };

export type MembershipReceiver = {
  /** Left out for the erased accounts together. */
  receiver?: MembershipActor;
  payments: number;
  amountKurus: number;
};

export type MembershipYearSummary = MembershipYear & {
  /** The records that stand, those without an account and the duplicates among them. */
  members: number;
  unlinked: number;
  duplicates: number;
  cancelled: number;
  /** The money of the records not cancelled, an erased person's too. */
  amountKurus: number;
  receivers: MembershipReceiver[];
};

export type MembershipMethod = 'cash' | 'transfer';
export type MembershipState = 'active' | 'unlinked' | 'duplicate' | 'cancelled' | 'erased';

/** One payment and the person it was for. */
export type Membership = {
  id: string;
  seasonId: string;
  state: MembershipState;
  /** Left out for a person without an account. */
  userId?: string;
  name?: string;
  /** Masked for an account; as typed, for who records, for a person without one. */
  email?: string;
  amountKurus: number;
  method: MembershipMethod;
  receivedBy?: MembershipActor;
  receivedOn: string;
  recordedBy?: MembershipActor;
  recordedAt: string;
  cancelledAt?: string;
  cancelledBy?: MembershipActor;
  /** The record a `duplicate` repeats. */
  duplicateOf?: string;
};

export type MembershipPage = { items: Membership[]; total: number; page: number; size: number };

/** Whom a payment can be recorded for; the address is masked. */
export type MembershipCandidate = {
  id: string;
  name: string;
  email: string;
  /** Already a member of the year today is in. */
  yearMember: boolean;
};

/** A payment to record, for an account (`userId`) or a person without one (`name`, `email`). */
export type NewMembership = {
  seasonId: string;
  userId?: string;
  name?: string;
  email?: string;
  method: MembershipMethod;
  /** Left out: the caller took the money. */
  receivedBy?: string;
  /** Left out: today, by core's clock. */
  receivedOn?: string;
};

/**
 * `replayed`: the request's key had written this record before and nothing was written now. That
 * record may have been cancelled since (`membership.state`); the person is then no member by it.
 */
export type RecordedMembership = { membership: Membership; replayed: boolean };

/** One person's records, newest year first, the cancelled ones too. */
export type PersonMemberships = {
  /**
   * Of the year today is in; `no_year` when there is none. A `member` whose payment is not on the
   * account yet has no item for it.
   */
  status: 'member' | 'not_member' | 'no_year';
  year?: MembershipYear;
  items: (Membership & { year: MembershipYear })[];
};

/** A year's settings (PUT /v1/seasons/{id}/membership); the whole of them is written each time. */
export type MembershipYearSettings = {
  startsOn: string;
  endsOn: string;
  feeKurus: number;
  paymentNote?: string;
};

/** A sending of the renewal mail; `people` is whom it went out to, not whom it reached. */
export type RenewalSending = { sentAt: string; people: number };

/** The mail that asks last year's members to renew, as it would be sent now. */
export type RenewalMail = {
  year: MembershipYear;
  previousYear: MembershipYear;
  /** How many people it would go to, and how many of them have no account. */
  recipients: number;
  withoutAccount: number;
  /** Last year's members it would not go to. */
  skipped: {
    renewed: number;
    /** On their account; who turned the announcements off without one counts in `recipients`. */
    optedOut: number;
    /** Their mail of the last sending has not left yet. */
    waiting: number;
    /** A closed account, or an address that is not theirs alone. */
    unreachable: number;
  };
  /** The last sending this year; left out before the first. */
  lastSent?: RenewalSending;
};

const RENEWAL = '/v1/memberships/renewal-mail';

const one = (id: string) => `/v1/memberships/${encodeURIComponent(id)}`;

/** core docs/club-membership.md; without CLUB_MEMBERSHIP core has none of these routes (404). */
export const membershipsApi = {
  /** Newest first; a year that has not begun comes only to who sets the years. */
  years: () => coreFetch<MembershipYearSummary[]>('/v1/memberships/years'),
  list: (params: {
    seasonId: string;
    state: Exclude<MembershipState, 'erased'>;
    q: string;
    page: number;
    size: number;
  }) => {
    const query = new URLSearchParams({
      seasonId: params.seasonId,
      state: params.state,
      page: String(params.page),
      size: String(params.size),
    });
    if (params.q.trim()) query.set('q', params.q.trim());
    return coreFetch<MembershipPage>(`/v1/memberships?${query}`);
  },
  /** 404: no such open account, or the memberships are off. */
  of: (userId: string) =>
    coreFetch<PersonMemberships>(`/v1/users/${encodeURIComponent(userId)}/memberships`),
  /** The caller's own, as core sent it (own-membership.ts reads it). */
  mine: (signal: AbortSignal) =>
    coreFetch<unknown>('/v1/users/me/membership', { cache: 'no-store', signal }),
  /** Three letters at least, ten people at most. */
  people: (q: string) =>
    coreFetch<MembershipCandidate[]>(`/v1/memberships/people?${new URLSearchParams({ q })}`),
  /** `key`: the same key for the same payment asked again, so core writes it once. */
  record: (entry: NewMembership, key: string, signal?: AbortSignal) =>
    coreFetch<RecordedMembership>('/v1/memberships', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify(entry),
      signal,
    }),
  /** Takes back a record entered by mistake; the row stays, and nothing brings it back. */
  cancel: (id: string) => coreFetch<Membership>(`${one(id)}/cancel`, { method: 'POST' }),
  /** Opens a year on a Season, or changes it; the records there are keep their amount. */
  setYear: (seasonId: string, settings: MembershipYearSettings, signal?: AbortSignal) =>
    coreFetch<MembershipYear>(`/v1/seasons/${encodeURIComponent(seasonId)}/membership`, {
      method: 'PUT',
      body: JSON.stringify(settings),
      signal,
    }),
  /** The "open your account" mail of a person without one, once more. */
  resendMail: (id: string) =>
    coreFetch<{ id: string; mailSends: number; mailLastAt: string | null }>(
      `${one(id)}/resend-mail`,
      { method: 'POST' },
    ),
  /** 404 while core does not send it; 422 outside a year, or in the first one. */
  renewal: (init?: RequestInit) => coreFetch<RenewalMail>(RENEWAL, init),
  /**
   * `lastSentAt`: the last sending the person saw, as core gave it; if there is a later one core
   * sends nothing (409). `key`: the same key for the same sending asked again.
   */
  sendRenewal: (lastSentAt: string | undefined, key: string, signal?: AbortSignal) =>
    coreFetch<RenewalSending & { replayed: boolean }>(RENEWAL, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({ lastSentAt }),
      signal,
    }),
};
