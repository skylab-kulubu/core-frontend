import type {
  Membership,
  MembershipCandidate,
  MembershipYearSettings,
  MembershipYearSummary,
  RenewalMail,
  NewMembership,
} from '@/lib/api/memberships';
import { todayInTurkey } from '@/lib/subject-requests';

/** `days` after today in Turkey, as YYYY-MM-DD. */
export function dayAt(days: number): string {
  const [y, m, d] = todayInTurkey().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export const ME = { id: 'u-elif', name: 'Elif Kaya' };
export const MERT = { id: 'u-mert', name: 'Mert Ak' };

const year = (over: Partial<MembershipYearSummary>): MembershipYearSummary => ({
  seasonId: 's-now',
  label: '2026–2027',
  startsOn: dayAt(-100),
  endsOn: dayAt(200),
  feeKurus: 2000,
  state: 'current',
  members: 0,
  unlinked: 0,
  duplicates: 0,
  cancelled: 0,
  amountKurus: 0,
  receivers: [],
  ...over,
});

export const THIS_YEAR = year({});
export const LAST_YEAR = year({
  seasonId: 's-old',
  label: '2025–2026',
  startsOn: dayAt(-465),
  endsOn: dayAt(-101),
  feeKurus: 1500,
  state: 'past',
});

export const NEXT_YEAR = year({
  seasonId: 's-next',
  label: '2027–2028',
  startsOn: dayAt(201),
  endsOn: dayAt(500),
  state: 'upcoming',
});

export const membership = (over: Partial<Membership>): Membership => ({
  id: 'm1',
  seasonId: 's-now',
  state: 'active',
  userId: 'u-ayse',
  name: 'Ayşe Yılmaz',
  email: 'a***@example.test',
  amountKurus: 2000,
  method: 'cash',
  receivedBy: MERT,
  receivedOn: dayAt(-3),
  recordedBy: ME,
  recordedAt: new Date().toISOString(),
  ...over,
});

/** What core counts for the renewal mail; the years come from the stand-in's own. */
type RenewalCounts = Omit<RenewalMail, 'year' | 'previousYear'>;

export const renewalCounts = (over: Partial<RenewalCounts> = {}): RenewalCounts => ({
  recipients: 74,
  withoutAccount: 2,
  skipped: { renewed: 41, optedOut: 3, waiting: 0, unreachable: 0 },
  ...over,
});

const PEOPLE: MembershipCandidate[] = [
  { id: 'u-ayse', name: 'Ayşe Yılmaz', email: 'a***@example.test', yearMember: false },
  { id: 'u-deniz', name: 'Deniz Er', email: 'd***@example.test', yearMember: false },
  { id: MERT.id, name: MERT.name, email: 'm***@example.test', yearMember: false },
];

type Call = {
  method: string;
  path: string;
  body?: NewMembership | { lastSentAt?: string };
  settings?: MembershipYearSettings;
  key?: string;
};

/**
 * core's membership routes over `fetch` (docs/club-membership.md): one record per key, one per
 * person and year. `lose` drops the answer of the next record after core wrote it; `refuse`
 * answers the next one in core's place and writes nothing.
 */
export function clubMembershipsCore(years: MembershipYearSummary[] = [THIS_YEAR]) {
  const core = {
    years,
    rows: [] as Membership[],
    calls: [] as Call[],
    people: PEOPLE,
    /** GET /v1/seasons */
    seasons: [{ id: 's-now', name: '2026-2027' }],
    lose: false,
    /** The person has no open account, or the memberships are off. */
    off: false,
    /** Whose payment waits for its link: a member already, the payment not among theirs. */
    linking: [] as string[],
    refuse: null as { status: number; body: Record<string, unknown> } | null,
    /** The accounts of verified addresses. */
    accounts: {} as Record<string, { id: string; name: string }>,
    /** Holds the next record's answer until it is called. */
    hold: null as Promise<void> | null,
    resend: { status: 202, body: { id: 'm1' } } as {
      status: number;
      body: Record<string, unknown>;
    },
    /** GET and POST /v1/memberships/renewal-mail; null: the mail is off (404). */
    renewal: null as RenewalCounts | null,
    /** Answers the next preview in core's place. */
    refusePreview: null as { status: number; body: Record<string, unknown> } | null,
    /** Holds the next preview's answer until it is called. */
    holdPreview: null as Promise<void> | null,
    renewalsSent: () => core.calls.filter((call) => call.method === 'POST' && isRenewal(call)),
    sent: () => core.calls.filter((call) => call.path === '/v1/memberships' && call.body),
  };
  const keys = new Map<string, string>();
  const isRenewal = (call: Call) => call.path === '/v1/memberships/renewal-mail';
  let renewalKey = '';

  function previewRenewal() {
    if (core.refusePreview) {
      const refused = core.refusePreview;
      core.refusePreview = null;
      return refused;
    }
    const year = core.years.find((one) => one.state === 'current');
    const previousYear = core.years.find((one) => one.state === 'past');
    if (!core.renewal) return { status: 404, body: { code: 'route_not_found' } };
    if (!year) return { status: 422, body: { code: 'membership_renewal_no_year' } };
    if (!previousYear) {
      return { status: 422, body: { code: 'membership_renewal_no_previous_year' } };
    }
    return { status: 200, body: { year, previousYear, ...core.renewal } };
  }

  function sendRenewal(lastSentAt: string | undefined, key: string) {
    const { renewal } = core;
    if (!renewal) return { status: 404, body: { code: 'route_not_found' } };
    const { lastSent } = renewal;
    if (lastSent && key === renewalKey) {
      return { status: 200, body: { ...lastSent, replayed: true } };
    }
    if (lastSent && lastSent.sentAt !== lastSentAt) {
      return { status: 409, body: { code: 'membership_renewal_already_sent', lastSent } };
    }
    if (!renewal.recipients) {
      return { status: 422, body: { code: 'membership_renewal_no_recipients' } };
    }
    renewalKey = key;
    const now = { sentAt: new Date().toISOString(), people: renewal.recipients };
    core.renewal = {
      recipients: 0,
      withoutAccount: 0,
      skipped: { ...renewal.skipped, waiting: renewal.recipients },
      lastSent: now,
    };
    return { status: 202, body: { ...now, replayed: false } };
  }

  /** GET /v1/users/{id}/memberships */
  function memberships(userId: string) {
    const year = core.years.find((one) => one.state === 'current');
    const items = core.rows
      .filter((row) => row.userId === userId)
      .map((row) => ({ ...row, year: core.years.find((one) => one.seasonId === row.seasonId) }));
    const paid = items.some(
      (row) => row.seasonId === year?.seasonId && !['cancelled', 'duplicate'].includes(row.state),
    );
    return {
      status: !year ? 'no_year' : paid || core.linking.includes(userId) ? 'member' : 'not_member',
      year,
      items,
    };
  }

  function record(entry: NewMembership, key: string) {
    const replayed = core.rows.find((row) => row.id === keys.get(key));
    if (replayed) return { status: 200, body: { membership: replayed, replayed: true } };
    const account = entry.email ? core.accounts[entry.email] : undefined;
    const existing = core.rows.find(
      (row) =>
        row.seasonId === entry.seasonId &&
        row.state !== 'cancelled' &&
        (entry.userId ? row.userId === entry.userId : row.email === entry.email),
    );
    if (existing) {
      const { id, name, receivedOn, recordedAt, recordedBy } = existing;
      return {
        status: 409,
        body: {
          code: 'membership_exists',
          membership: { id, name, receivedOn, recordedAt, recordedBy },
        },
      };
    }
    if (account) {
      return { status: 409, body: { code: 'membership_address_has_account', person: account } };
    }
    const of = core.years.find((one) => one.seasonId === entry.seasonId)!;
    const receivedOn = entry.receivedOn ?? todayInTurkey();
    if (receivedOn < of.startsOn || receivedOn > of.endsOn) {
      return { status: 422, body: { code: 'membership_received_outside_year' } };
    }
    const person = core.people.find((one) => one.id === entry.userId);
    const row = membership({
      id: `m${core.rows.length + 1}`,
      seasonId: entry.seasonId,
      state: entry.userId ? 'active' : 'unlinked',
      userId: entry.userId,
      name: person?.name ?? entry.name ?? 'Ayşe Yılmaz',
      email: person?.email ?? entry.email,
      amountKurus: of.feeKurus,
      method: entry.method,
      receivedBy: entry.receivedBy
        ? { id: entry.receivedBy, name: core.people.find((p) => p.id === entry.receivedBy)!.name }
        : ME,
      receivedOn,
      recordedBy: ME,
    });
    core.rows.unshift(row);
    keys.set(key, row.id);
    return { status: 201, body: { membership: row, replayed: false } };
  }

  function cancel(id: string) {
    const row = core.rows.find((one) => one.id === id);
    if (!row) return { status: 404, body: {} };
    if (row.state === 'cancelled') {
      return { status: 409, body: { code: 'membership_already_cancelled' } };
    }
    Object.assign(row, {
      state: 'cancelled',
      cancelledAt: new Date().toISOString(),
      cancelledBy: ME,
    });
    return { status: 200, body: row };
  }

  function setYear(seasonId: string, settings: MembershipYearSettings) {
    const { startsOn, endsOn } = settings;
    const old = core.years.find((one) => one.seasonId === seasonId);
    const others = core.years.filter((one) => one !== old);
    const today = todayInTurkey();
    const closed = endsOn < today || (old && old.endsOn < today);
    const later = old && startsOn > old.startsOn;
    const code = closed
      ? 'membership_year_closed'
      : later && core.rows.some((row) => row.seasonId === seasonId)
        ? 'membership_year_has_payments'
        : others.some((one) => startsOn <= one.endsOn && one.startsOn <= endsOn)
          ? 'membership_year_overlap'
          : null;
    if (code) return { status: 409, body: { code } };
    const written = {
      ...(old ?? { ...THIS_YEAR, seasonId }),
      paymentNote: undefined,
      ...settings,
      label: `${startsOn.slice(0, 4)}–${endsOn.slice(0, 4)}`,
      state: startsOn > today ? ('upcoming' as const) : ('current' as const),
    };
    core.years = [written, ...others].sort((a, b) => (a.startsOn < b.startsOn ? 1 : -1));
    return { status: 200, body: written };
  }

  async function answer(call: Call, url: URL): Promise<{ status: number; body: unknown }> {
    if (call.path === '/v1/memberships/years') return { status: 200, body: core.years };
    if (call.path === '/v1/memberships/people') {
      const q = url.searchParams.get('q')!.toLocaleLowerCase('tr');
      const found = core.people.filter((one) => one.name.toLocaleLowerCase('tr').includes(q));
      return { status: 200, body: found };
    }
    const person = /^\/v1\/users\/([^/]+)\/memberships$/.exec(call.path);
    if (person)
      return core.off ? { status: 404, body: {} } : { status: 200, body: memberships(person[1]) };
    if (call.path === '/v1/seasons') return { status: 200, body: core.seasons };
    if (call.path.endsWith('/resend-mail')) return core.resend;
    if (isRenewal(call) && call.method === 'GET') {
      const held = core.holdPreview;
      core.holdPreview = null;
      if (held) await held;
      return previewRenewal();
    }
    if (call.method === 'GET') {
      const state = url.searchParams.get('state');
      const items = core.rows.filter(
        (row) =>
          row.seasonId === url.searchParams.get('seasonId') &&
          (state === 'active' ? row.state !== 'cancelled' : row.state === state),
      );
      return { status: 200, body: { items, total: items.length, page: 1, size: 25 } };
    }
    if (core.hold) await core.hold;
    if (core.refuse) {
      const refused = core.refuse;
      core.refuse = null;
      return refused;
    }
    const [, , , id] = call.path.split('/');
    const written = call.settings
      ? setYear(id, call.settings)
      : call.path.endsWith('/cancel')
        ? cancel(id)
        : isRenewal(call)
          ? sendRenewal((call.body as { lastSentAt?: string }).lastSentAt, call.key!)
          : record(call.body as NewMembership, call.key!);
    if (core.lose) {
      core.lose = false;
      throw new TypeError('Failed to fetch');
    }
    return written;
  }

  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input).replace(/^\/api\/bff\/core/, ''), 'https://core.test');
    const headers = new Headers(init?.headers);
    const call: Call = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      ...(init?.body
        ? { [init.method === 'PUT' ? 'settings' : 'body']: JSON.parse(String(init.body)) }
        : {}),
      key: headers.get('Idempotency-Key') ?? undefined,
    };
    core.calls.push(call);
    const { status, body } = await answer(call, url);
    return {
      status,
      ok: status < 300,
      headers: new Headers(),
      text: async () => JSON.stringify(body),
    } as Response;
  }) as typeof fetch;
  return core;
}
