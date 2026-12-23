import { AWARD_TEMPLATE_ID } from '@/lib/certificate-layout';
import type { Award, AwardCertificates, AwardIssue } from '@/lib/api/competition-awards';
import type {
  CertificateBatch,
  CertificateBatchJob,
  CertificateMailState,
  CertificateTemplateBinding,
} from '@/lib/api/certificates';
import type { Competition, Entrant, Result, ResultRow } from '@/lib/api/competitions';

/** An answer as core gives it; `body` of 4xx and 5xx is a problem. */
export type CoreAnswer = { status: number; body?: unknown };

type Certificate = AwardCertificates['certificates'][number] & {
  version: number;
  /** Revoked by a later version, not by a person. */
  superseded?: boolean;
  templateId: string;
};
type Batch = Omit<CertificateBatch, 'queuedCount' | 'issuedCount' | 'failedCount'> & {
  awardId: string;
  version: number;
  jobs: CertificateBatchJob[];
};
type Template = { id: string; name: string; ownerTeam: string; system: boolean; kinds: string[] };

/** One who may read, issue and revoke; who edits the Event; who is neither (staff). */
export type Reader = { read?: boolean; issue?: boolean; revoke?: boolean; edit?: boolean };

const CLUB: Template = {
  id: AWARD_TEMPLATE_ID,
  name: 'SKY LAB Varsayılan Derece Sertifikası',
  ownerTeam: '',
  system: true,
  kinds: ['recipientName', 'awardTitle'],
};

const copy = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)));

/**
 * A stand-in core of one Competition's Award certificates, for Jest and the browser specs. As in
 * core (internal/certificate, award.go and award_postgres.go): asking for them again makes no
 * second certificate or mail; a job waiting is `pending`; failed jobs and failed mails go again;
 * one a person revoked stays revoked, and what waited to take its place is cancelled; a reissue is
 * refused while one waits and, asked for with `unlessReplaced`, once a later certificate is out; a
 * template needs `awardTitle` to serve an Award; and a later version
 * takes the certificates over (`follow`).
 *
 * Its work goes on when the test says so: `work` makes the certificates waiting, `post` sends the
 * mails, `follow` moves to the last version. Not in it: attempts and their times, the Event's
 * status, PDFs.
 */
export function awardCertificatesCore({
  competition: start,
  awards: defined,
  entrants: entered,
  rows,
  templates = [CLUB],
  reader = { read: true, issue: true, revoke: true, edit: true },
  mailOn = true,
}: {
  competition: Competition;
  awards: Award[];
  entrants: Entrant[];
  /** Of the first published version; none without them. */
  rows?: ResultRow[];
  templates?: Template[];
  reader?: Reader;
  mailOn?: boolean;
}) {
  let competition = copy(start);
  let awards = copy(defined);
  const entrants = copy(entered);
  const versions: Result[] = [];
  let standsOn: number | undefined;
  let certificates: Certificate[] = [];
  let batches: Batch[] = [];
  let bindings: CertificateTemplateBinding[] = [];
  let mail = mailOn;
  let ticks = 0;
  /** Tickets without an address, and those whose certificate cannot be made. */
  const unreachable = new Set<string>();
  const broken = new Map<string, string>();
  /** Who was mailed, once for each mail. */
  const mailed: string[] = [];

  const now = () => new Date(Date.parse('2026-12-24T10:00:00Z') + ++ticks * 1000).toISOString();
  const names = () =>
    new Map(
      entrants.flatMap((one) => one.members.map((m) => [m.ticketId, m.displayName] as const)),
    );
  const latest = () => versions.at(-1);

  type Grant = {
    awardId: string;
    title: string;
    rank: number;
    teamName?: string;
    ticketId: string;
  };
  const grantsOf = (result: Result): Grant[] =>
    result.rows.flatMap((row) =>
      (row.awards ?? []).flatMap((award) =>
        (row.members ?? entrants.find((one) => one.id === row.entrantId)?.members ?? []).map(
          ({ ticketId }) => ({
            awardId: award.id,
            title: award.title,
            rank: row.rank,
            teamName: row.members ? row.displayName : undefined,
            ticketId,
          }),
        ),
      ),
    );
  const same = (one: { awardId: string; ticketId: string }) => (certificate: Certificate) =>
    certificate.award.awardId === one.awardId && certificate.ticketId === one.ticketId;
  const waits = (job: CertificateBatchJob) => job.status === 'queued';

  /** The jobs waiting to take a certificate's place. */
  const waitingFor = (one: Certificate) =>
    batches
      .filter((batch) => batch.awardId === one.award.awardId)
      .flatMap((batch) => batch.jobs)
      .filter((job) => waits(job) && job.ticketId === one.ticketId);

  const templateFor = (awardId: string) => {
    for (const [scope, key] of [
      ['award', awardId],
      ['competition', competition.id],
      ['event', competition.eventId],
    ] as const) {
      const id = bindings.find((one) => one.scope === scope && one.scopeKey === key)?.templateId;
      const template = templates.find((one) => one.id === id && one.kinds.includes('awardTitle'));
      if (template) return { template, source: scope as string };
    }
    return { template: CLUB, source: 'clubDefault' };
  };

  /** What a certificate of the Event itself takes: with or without the layer of Awards. */
  const eventResolution = () => {
    const id = bindings.find((one) => one.scope === 'event')?.templateId;
    const template = templates.find((one) => one.id === id);
    if (!template) return null;
    const { kinds, ...rest } = template;
    // As core leaves it for who may not read the template: empty
    const layout = { elements: kinds.length ? kinds.map((kind) => ({ kind })) : null };
    return { template: rest, version: { version: 1, layout }, source: 'event' };
  };

  const addBatch = (reason: Batch['reason'], awardId: string, tickets: string[]) => {
    const id = `b${batches.length + 1}`;
    const { template, source } = templateFor(awardId);
    batches = [
      {
        id,
        eventId: competition.eventId,
        templateVersionId: template.id,
        templateSource: source,
        reason,
        status: 'queued',
        awardId,
        version: latest()!.version,
        totalCount: tickets.length,
        createdAt: now(),
        jobs: tickets.map((ticketId, at) => ({
          id: `${id}-${at}`,
          ticketId,
          status: 'queued',
          attemptCount: 0,
        })),
      },
      ...batches,
    ];
    return batches[0];
  };
  const counted = ({ jobs, version: _, ...batch }: Batch) => {
    const count = (status: string) => jobs.filter((job) => job.status === status).length;
    const [queued, issued, failed] = [count('queued'), count('issued'), count('failed')];
    const ended = failed ? (issued ? 'partial' : 'failed') : issued ? 'completed' : 'cancelled';
    return {
      ...batch,
      status: queued ? 'queued' : ended,
      queuedCount: queued,
      issuedCount: issued,
      failedCount: failed,
    } as CertificateBatch & { awardId: string };
  };
  const queueMail = (certificate: Certificate) => {
    certificate.mail = {
      status: 'queued',
      attempts: 0,
      ...(mail ? {} : { errorCode: 'award_mail_off' }),
      updatedAt: now(),
    } satisfies CertificateMailState;
  };

  /** SyncAwards; `follow` is core's own pass, which leaves the mails alone. */
  function sync(follow: boolean): AwardIssue & { batches: CertificateBatch[] } {
    const result = latest()!;
    for (const batch of batches)
      for (const job of batch.jobs)
        if (job.status === 'failed' || (waits(job) && batch.version !== result.version))
          job.status = 'cancelled';
    standsOn = result.version;
    const out = {
      queued: 0,
      pending: 0,
      unchanged: 0,
      revoked: 0,
      withoutRecipient: 0,
      revokedByHand: 0,
      mailsQueued: 0,
      batches: [] as CertificateBatch[],
    };
    const grants = grantsOf(result);
    const queued = new Map<string, string[]>();
    for (const grant of grants) {
      const theirs = certificates.filter(same(grant));
      const last = theirs.find((one) => !one.revokedAt) ?? theirs.at(-1);
      const pending = batches.some(
        (batch) =>
          batch.awardId === grant.awardId &&
          batch.jobs.some((job) => waits(job) && job.ticketId === grant.ticketId),
      );
      const reachable = !unreachable.has(grant.ticketId);
      const changed =
        last &&
        (last.award.title !== grant.title ||
          last.award.rank !== grant.rank ||
          (last.award.teamName ?? '') !== (grant.teamName ?? '') ||
          last.recipientName !== names().get(grant.ticketId));
      if (pending) out.pending += 1;
      else if (last && !last.revokedAt && (!reachable || !changed)) out.unchanged += 1;
      else if (last?.revokedAt && !last.superseded) out.revokedByHand += 1;
      else if (!reachable) out.withoutRecipient += 1;
      else {
        queued.set(grant.awardId, [...(queued.get(grant.awardId) ?? []), grant.ticketId]);
        out.queued += 1;
      }
    }
    for (const one of certificates) {
      const granted = grants.some((grant) => same(grant)(one));
      if (one.revokedAt || granted) continue;
      Object.assign(one, { revokedAt: now(), status: 'revoked', superseded: true });
      out.revoked += 1;
    }
    out.batches = [...queued].map(([awardId, tickets]) =>
      counted(addBatch('award', awardId, tickets)),
    );
    if (!follow)
      for (const one of certificates)
        if (!one.revokedAt && one.mail?.status === 'failed' && !waitingFor(one).length) {
          queueMail(one);
          out.mailsQueued += 1;
        }
    return out;
  }

  const problem = (status: number, code?: string): CoreAnswer => ({
    status,
    body: { status, title: 'Refused', ...(code ? { code } : {}) },
  });
  const ok = (body: unknown, status = 200): CoreAnswer => ({ status, body: copy(body) });

  function certificateWrite(
    serial: string,
    verb: string,
    body?: Record<string, unknown>,
  ): CoreAnswer {
    const one = certificates.find((certificate) => certificate.serial === serial);
    if (!one) return problem(404);
    if (verb === 'revoke') {
      if (!reader.revoke) return problem(403);
      if (one.revokedAt) return { status: 204 };
      Object.assign(one, { revokedAt: now(), status: 'revoked' });
      for (const job of waitingFor(one)) job.status = 'cancelled';
      if (one.mail?.status === 'queued')
        one.mail = { ...one.mail, status: 'cancelled', errorCode: 'revoked' };
      return { status: 204 };
    }
    if (!reader.issue) return problem(403);
    if (verb === 'mail/resend') {
      if (one.revokedAt) return problem(409);
      const waiting = one.mail?.status === 'queued';
      if (!waiting) queueMail(one);
      return ok({ queued: waiting ? 0 : 1, alreadyQueued: waiting ? 1 : 0 });
    }
    if (!one.revokedAt && !reader.revoke) return problem(403);
    if (competition.status === 'cancelled') return problem(409, 'competition_status');
    const holder = { awardId: one.award.awardId, ticketId: one.ticketId };
    const granted = grantsOf(latest()!).some(
      (grant) => grant.awardId === holder.awardId && grant.ticketId === holder.ticketId,
    );
    if (!granted) return problem(409, 'award_not_granted');
    if (waitingFor(one).length) return problem(409);
    const later = certificates.some(
      (other) => same(holder)(other) && Date.parse(other.issuedAt) > Date.parse(one.issuedAt),
    );
    if (body?.unlessReplaced && later) return problem(409, 'certificate_replaced');
    return ok(counted(addBatch('reissue', holder.awardId, [holder.ticketId])), 202);
  }

  /** core's answer to one request; undefined for a route it does not have. */
  function answer(method: string, path: string, body?: Record<string, unknown>) {
    const at = `/v1/competitions/${competition.id}`;
    const route = `${method} ${path}`;
    const binds = Boolean(reader.edit);
    let found: RegExpMatchArray | null;
    if (route === `GET ${at}`) return ok(competition);
    if (route === `GET ${at}/awards`) return ok(awards);
    if (route === `GET ${at}/entrants`) return ok(entrants);
    if ((found = path.match(/\/awards\/([^/]+)$/)) && method === 'PATCH') {
      awards = awards.map((one) => (one.id === found![1] ? { ...one, ...body } : one));
      return ok(awards.find((one) => one.id === found![1]));
    }
    if (route === `GET ${at}/certificates`) {
      if (!reader.read) return problem(403);
      return ok({
        latestVersion: latest()?.version,
        issuedVersion: standsOn,
        canIssue: Boolean(reader.issue),
        mailOn: mail,
        awards: awards
          .filter((one) => !one.archivedAt)
          .map(({ id, title }) => {
            const { template, source } = templateFor(id);
            return {
              awardId: id,
              title,
              templateId: template.id,
              templateName: template.name,
              source,
            };
          }),
        batches: batches.map(counted),
        certificates: certificates.map(
          ({ version: _v, superseded: _s, templateId: _t, ...one }) => one,
        ),
      });
    }
    if ((found = path.match(/\/results\/(\d+)(\/certificates)?$/))) {
      const version = versions.find((one) => one.version === Number(found![1]));
      if (!version) return problem(404);
      if (!found[2]) return ok(version);
      if (!reader.issue) return problem(403);
      if (competition.status === 'cancelled') return problem(409, 'competition_status');
      if (version !== latest()) return problem(409, 'result_outdated');
      return ok(sync(false), 202);
    }
    if ((found = path.match(/^\/v1\/certificate-batches\/([^/]+)$/))) {
      const batch = batches.find((one) => one.id === found![1]);
      if (!batch) return problem(404);
      return reader.read ? ok({ ...counted(batch), jobs: batch.jobs }) : problem(403);
    }
    if ((found = path.match(/^\/v1\/certificates\/([^/]+)\/(revoke|reissue|mail\/resend)$/)))
      return certificateWrite(found[1], found[2], body);
    if (route === `GET /v1/events/${competition.eventId}/certificate-template`)
      return ok({
        resolution: eventResolution(),
        eventTemplate: null,
        // Not the club's for Awards: an Event may not be bound to it
        choices: templates
          .filter((one) => one.id !== AWARD_TEMPLATE_ID)
          .map(({ kinds: _, ...one }) => ({ ...one, version: 1 })),
      });
    if (route === 'GET /v1/certificate-templates')
      return ok(
        templates.map(({ kinds, ...one }) => ({
          ...one,
          publishedVersion: { version: 1, layout: { elements: kinds.map((kind) => ({ kind })) } },
        })),
      );
    if (route === 'GET /v1/certificate-template-bindings') return ok(binds ? bindings : []);
    if (route === 'PUT /v1/certificate-template-bindings') {
      const { scope, scopeKey, templateId } = body as CertificateTemplateBinding;
      if (!binds) return problem(403);
      const template = templates.find((one) => one.id === templateId);
      if (!template) return problem(404);
      if (scope !== 'event' && !template.kinds.includes('awardTitle'))
        return problem(400, 'template_award_title_missing');
      const kept = bindings.filter((one) => one.scope !== scope || one.scopeKey !== scopeKey);
      const bound = { id: `${scope}-${scopeKey}`, scope, scopeKey, templateId, updatedAt: now() };
      bindings = [...kept, bound];
      return ok(bound);
    }
    if ((found = path.match(/^\/v1\/certificate-template-bindings\/([^/]+)\/([^/]+)$/))) {
      if (!binds) return problem(403);
      const [, scope, key] = found;
      bindings = bindings.filter((one) => one.scope !== scope || one.scopeKey !== key);
      return { status: 204 };
    }
    return undefined;
  }

  const core = {
    answer,
    /** A published version of `rows`. */
    publish: (next: ResultRow[]) => {
      const version = versions.length + 1;
      versions.push({
        competitionId: competition.id,
        version,
        publishedAt: now(),
        publishedByName: 'Ayşe',
        entrants: next.length,
        rows: copy(next),
      });
      competition = { ...competition, latestResult: { version, publishedAt: now() } };
    },
    /** Asked for by somebody who may. */
    issue: () => sync(false),
    /** Makes the certificates waiting. */
    work: () => {
      for (const batch of [...batches].reverse())
        for (const job of batch.jobs.filter(waits)) {
          job.attemptCount += 1;
          const code = broken.get(job.ticketId);
          if (code) {
            Object.assign(job, { status: 'failed', errorCode: code });
            continue;
          }
          const grant = grantsOf(latest()!).find(
            (one) => one.awardId === batch.awardId && one.ticketId === job.ticketId,
          )!;
          for (const one of certificates.filter(same(grant)))
            if (!one.revokedAt)
              Object.assign(one, {
                revokedAt: now(),
                status: 'revoked',
                superseded: one.version !== batch.version,
              });
          const issued: Certificate = {
            serial: `S${certificates.length + 1}`,
            ticketId: grant.ticketId,
            recipientName: names().get(grant.ticketId) ?? '',
            award: {
              awardId: grant.awardId,
              title: grant.title,
              rank: grant.rank,
              ...(grant.teamName ? { teamName: grant.teamName } : {}),
            },
            status: 'valid',
            issuedAt: now(),
            version: batch.version,
            templateId: batch.templateVersionId,
          };
          queueMail(issued);
          certificates = [...certificates, issued];
          Object.assign(job, { status: 'issued', certificateId: issued.serial });
        }
    },
    /** Sends the mails waiting; those of `refused` Tickets fail. */
    post: (refused: string[] = []) => {
      if (!mail) return;
      for (const one of certificates) {
        if (one.mail?.status !== 'queued') continue;
        const at = now();
        if (refused.includes(one.ticketId)) {
          one.mail = { status: 'failed', attempts: 1, errorCode: 'skynotify_400', updatedAt: at };
        } else {
          one.mail = { status: 'sent', attempts: 1, sentAt: at, updatedAt: at };
          mailed.push(one.ticketId);
        }
      }
    },
    /** core's own pass: the certificates go over to the last version. */
    follow: () => {
      if (standsOn !== undefined && standsOn !== latest()?.version) sync(true);
    },
    switchMail: (on: boolean) => {
      mail = on;
    },
    /** The next certificate of this Ticket cannot be made, for `code`; mended without one. */
    breakTicket: (ticketId: string, code?: string) => {
      if (code) broken.set(ticketId, code);
      else broken.delete(ticketId);
    },
    /** This Ticket has no address. */
    hideAddress: (ticketId: string) => {
      unreachable.add(ticketId);
    },
    /** The person has another name now, as their account says. */
    rename: (ticketId: string, displayName: string) => {
      for (const { members } of entrants)
        for (const one of members) if (one.ticketId === ticketId) one.displayName = displayName;
    },
    /** Somebody else's write: the page is not told. */
    write: (serial: string, verb: 'revoke' | 'reissue' | 'mail/resend') =>
      certificateWrite(serial, verb),
    cancel: () => {
      competition = { ...competition, status: 'cancelled' };
    },
    mailed,
    certificates: () => copy(certificates),
  };
  if (rows) core.publish(rows);
  return core;
}
