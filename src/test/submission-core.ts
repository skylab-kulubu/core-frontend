import type { StageSubmission, SubmissionSettings } from '@/lib/api/competition-submissions';
import type { Competition } from '@/lib/api/competitions';
import { refuse } from './competition-core';

/** As an answer has it: what is undefined is not there. */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

export const ZIP = 'application/zip';
export const PDF = 'application/pdf';

export const settingsOf = (values: Partial<SubmissionSettings> = {}): SubmissionSettings => ({
  opensAt: null,
  closesAt: '2099-12-25T20:59:00Z',
  acceptsLinks: true,
  acceptsFiles: true,
  maxFiles: 3,
  maxFileMib: 50,
  fileTypes: [ZIP, PDF],
  updatedAt: '2026-12-20T09:00:00.123456Z',
  ...values,
});

export const fileOf = (mediaId: string, name: string, scan: 'pending' | 'clean' | 'rejected') => ({
  mediaId,
  name,
  type: name.endsWith('.pdf') ? PDF : ZIP,
  size: 4_200_000,
  scan,
});

/** A version an Entrant sent, waiting for its decision. */
export const versionOf = (
  entrantId: string,
  version = 1,
  values: Partial<StageSubmission> = {},
): StageSubmission => ({
  id: `${entrantId}-v${version}`,
  entrantId,
  version,
  links: [`https://example.org/${entrantId}/${version}`],
  files: [],
  submittedAs: 'entrant',
  submittedAt: `2026-12-2${version}T18:40:00Z`,
  late: false,
  status: 'pending',
  contentRemoved: false,
  ...values,
});

type Person = { id: string; displayName: string; status?: string; members?: string[] };

/**
 * A stand-in core of what the Entrants of one Stage (`st1`) hand in, for Jest and the browser. As
 * in core (submissions.go, submission_review.go, submission_settings.go): the last version alone is
 * decided on, with a reason for all but `accepted` and `pending`; an emptied one only goes back
 * from `disqualified`; after that no other is sent; neither is written over what came since the
 * version or the status it was made from; the settings are saved over the ones they were
 * made from; an organizer sends after the close too, then late.
 *
 * Not in it: an Entrant's own requests, the checks of a link and of an uploaded file, scores.
 */
export function submissionCore({
  competition: values = {},
  settings: start = settingsOf(),
  people,
  versions: sent = [],
  off = false,
  competes = false,
  now = Date.now,
}: {
  competition?: Partial<Competition>;
  settings?: SubmissionSettings | null;
  people: Person[];
  versions?: StageSubmission[];
  /** core with the submissions turned off. */
  off?: boolean;
  /** The reader is one of the Entrants. */
  competes?: boolean;
  now?: () => number;
}) {
  const competition: Competition = {
    id: 'c1',
    eventId: 'e1',
    ownerTeam: 'GAMELAB',
    name: 'Oyun yarışması',
    description: '',
    entrantMode: 'individual',
    status: 'running',
    stages: [
      {
        id: 'st1',
        position: 1,
        strategy: 'manual',
        config: {},
        configVersion: 1,
        visibility: 'hidden',
        endsAt: '2099-12-25T20:59:00Z',
        updatedAt: '2026-12-01T09:00:00Z',
      },
    ],
    createdAt: '',
    updatedAt: '',
    can: { publish: true, assignStaff: false, archive: true },
    ...values,
  };
  let settings = start && copy(start);
  let versions = copy(sent);
  const history: Array<{
    id: string;
    kind: string;
    data: object;
    actorName: string;
    personName?: string;
    at: string;
  }> = [];
  let clock = 0;
  const stamp = () => new Date(now() + ++clock).toISOString();
  const wrote = (kind: string, data: object, personName?: string) =>
    history.unshift({
      id: `h${history.length + 1}`,
      kind,
      data: { stageId: 'st1', ...data },
      actorName: 'Deniz Örnek',
      personName,
      at: stamp(),
    });

  const of = (entrantId: string) =>
    versions.filter((one) => one.entrantId === entrantId).sort((a, b) => b.version - a.version);
  const lasts = () =>
    [...new Set(versions.map((one) => one.entrantId))]
      .map((entrantId) => of(entrantId)[0])
      .sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt));
  /** An earlier look at them than there is: core says what the last one is now. */
  const changed = (last?: StageSubmission): never => {
    throw {
      status: 409,
      code: 'submission_changed',
      lastVersion: last?.version ?? 0,
      lastStatus: last?.status,
    };
  };
  const active = ({ status }: Person) => (status ?? 'active') === 'active';
  const find = (id: string) =>
    versions.find((one) => one.id === id) ?? refuse(404, 'submission_not_found');
  const put = (next: StageSubmission) => {
    versions = versions.map((one) => (one.id === next.id ? next : one));
    return next;
  };

  const core = {
    /** Another version, as the Entrant sends one meanwhile. */
    sends: (one: StageSubmission) => {
      versions = [...versions, copy(one)];
    },
    /** Somebody else's settings, saved meanwhile. */
    saves: (next: Partial<SubmissionSettings>) => {
      settings = { ...settingsOf(), ...settings, ...next, updatedAt: stamp() };
    },
    /** The scan of a file ends. */
    scanned: (mediaId: string, scan: 'clean' | 'rejected') => {
      versions = versions.map((one) => ({
        ...one,
        files: one.files.map((file) => (file.mediaId === mediaId ? { ...file, scan } : file)),
      }));
    },
    /** Whatever the history has besides. */
    wrote,
    settings: () => copy(settings),
    versions: (entrantId: string) => copy(of(entrantId)),
    decide: (
      id: string,
      {
        status,
        reason,
        basedOnStatus,
      }: { status: string; reason?: string; basedOnStatus?: string },
    ) => {
      const one = find(id);
      if (!reason && status !== 'accepted' && status !== 'pending') refuse(400, 'reason_required');
      if (competition.status === 'cancelled') refuse(409, 'competition_status');
      const back = one.contentRemoved && one.status === 'disqualified' && status === 'pending';
      const [last] = of(one.entrantId);
      if (last !== one || (one.contentRemoved && !back)) changed(last);
      if (one.status === status && one.statusReason === reason) return one;
      if (basedOnStatus !== undefined && basedOnStatus !== one.status) changed(one);
      wrote('submission_status', {
        entrantId: one.entrantId,
        version: one.version,
        from: one.status,
        to: status,
      });
      return put({
        ...one,
        status: status as StageSubmission['status'],
        statusReason: reason,
        statusAt: stamp(),
      });
    },
    send: (body: {
      entrantId: string;
      links: string[];
      files: string[];
      basedOnVersion?: number;
    }) => {
      if (!['open', 'running', 'closed'].includes(competition.status))
        refuse(409, 'competition_status');
      if (!settings) return refuse(409, 'submissions_not_taken');
      const [last] = of(body.entrantId);
      const again =
        last?.submittedAs === 'organizer' &&
        String(last.links) === String(body.links) &&
        String(last.files.map(({ mediaId }) => mediaId)) === String(body.files);
      if (again) return last;
      if (last?.status === 'disqualified') refuse(409, 'submission_disqualified');
      if (body.basedOnVersion !== undefined && body.basedOnVersion !== (last?.version ?? 0))
        changed(last);
      const one = versionOf(body.entrantId, (last?.version ?? 0) + 1, {
        links: body.links,
        files: body.files.map(
          (mediaId) =>
            versions.flatMap(({ files }) => files).find((file) => file.mediaId === mediaId) ??
            fileOf(mediaId, `${mediaId}.zip`, 'pending'),
        ),
        submittedAs: 'organizer',
        submittedAt: stamp(),
        late: Date.parse(settings.closesAt) <= now(),
      });
      versions = [...versions, one];
      wrote('submission_sent', { entrantId: one.entrantId, version: one.version });
      return one;
    },
    empty: (id: string) => {
      if (!competition.can?.archive) refuse(403, 'forbidden');
      const one = find(id);
      wrote('submission_removed', { entrantId: one.entrantId, version: one.version });
      put({ ...one, links: [], files: [], statusReason: undefined, contentRemoved: true });
      return undefined;
    },
    save: ({ basedOn, ...next }: SubmissionSettings & { basedOn: string | null }) => {
      if ((settings?.updatedAt ?? null) !== basedOn) refuse(409, 'stage_changed');
      wrote('updated', {
        fields: ['submissions.closesAt'],
        changes: [
          { field: 'submissions.closesAt', from: settings?.closesAt ?? null, to: next.closesAt },
        ],
      });
      settings = { ...next, updatedAt: stamp() };
      return { settings };
    },
    /** What a request under `/v1` is answered with, as it goes over the wire. */
    answer: (method: string, url: URL, body: any): { status: number; json: unknown } => {
      const [, , kind, , what, , part, id = '', action, mediaId] = url.pathname.split('/');
      const board = {
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'manual',
        public: { state: 'hidden', audience: 'nobody', asOf: null },
        rows: people.filter(active).map(({ id: entrantId, displayName }) => ({
          entrantId,
          displayName,
          rank: null,
          score: null,
          rawScore: null,
          entryId: null,
        })),
      };
      const entrants = people.map(({ id: entrantId, displayName, status, members }) => ({
        id: entrantId,
        competitionId: 'c1',
        kind: members ? 'team' : 'person',
        status: status ?? 'active',
        displayName,
        members: (members ?? [displayName]).map((name, at) => ({
          ticketId: `${entrantId}-b${at}`,
          ticketType: 'user',
          displayName: name,
        })),
        createdAt: '',
      }));
      const reviews = () => {
        if (competes) refuse(403, 'competes_here');
      };
      const routes: Record<string, [number, () => unknown]> = {
        'GET submission-settings': [200, () => ({ settings })],
        'PUT submission-settings': [200, () => core.save(body)],
        'GET submissions': [
          200,
          () => {
            const entrantId = url.searchParams.get('entrantId');
            return entrantId ? of(entrantId) : lasts();
          },
        ],
        'POST submissions': [201, () => core.send(body)],
        'POST submissions/status': [200, () => core.decide(id, body)],
        'DELETE submissions/content': [204, () => core.empty(id)],
        'POST submissions/files': [
          201,
          () => ({
            url: `https://files.example.org/${mediaId}`,
            expiresAt: new Date(now() + 300_000).toISOString(),
          }),
        ],
      };
      const reads: Record<string, unknown> = {
        '': competition,
        leaderboard: board,
        entrants,
        history,
      };
      try {
        if (kind === 'events')
          return { status: 200, json: url.search.includes('inactive') ? [] : [competition] };
        if (kind === 'media' && method === 'POST')
          return { status: 201, json: { id: `m${++clock}`, status: 'scanning' } };
        if (kind !== 'competitions') refuse(404, 'route_not_found');
        if (what === 'stages' && part?.startsWith('submission')) {
          if (off) refuse(404, 'route_not_found');
          const name = `${method} ${[part, action].filter(Boolean).join('/')}`;
          const [status, run] = routes[name] ?? refuse(404, 'route_not_found');
          if (name !== 'GET submission-settings') reviews();
          return { status, json: run() };
        }
        if (method !== 'GET') refuse(404, 'route_not_found');
        return { status: 200, json: reads[what ?? ''] ?? [] };
      } catch (refused) {
        const { status } = refused as { status?: number };
        if (!status) throw refused;
        return { status, json: { title: 'Refused', ...(refused as object) } };
      }
    },
  };
  return core;
}
