import type {
  AwardBatch,
  AwardCertificate,
  AwardCertificates,
  AwardIssue,
} from '@/lib/api/competition-awards';
import type { CertificateBatch } from '@/lib/api/certificates';
import type { Entrant, Result } from '@/lib/api/competitions';

/**
 * What the panel works out of a Competition's Award certificates (core
 * docs/award-certificates.md): what asking for them would do, which certificate stands for whom,
 * and what could not be made.
 */

/** One Award for one person of the published result. */
type Grant = { awardId: string; title: string; rank: number; teamName?: string; ticketId: string };

/** The people's names now, by their Tickets. */
const namesOf = (entrants: readonly Entrant[]) =>
  new Map(
    entrants.flatMap((one) =>
      one.members.map((member) => [member.ticketId, member.displayName] as const),
    ),
  );

/** Who the version gives what: a team's as published, a person's own Ticket. */
function grantsOf(result: Result, entrants: readonly Entrant[]): Grant[] {
  return result.rows.flatMap((row) => {
    const team = Boolean(row.members?.length);
    const tickets = team
      ? row.members!.map((member) => member.ticketId)
      : [
          entrants.find((one) => one.id === row.entrantId)?.members[0]?.ticketId ??
            // Not known: still one person
            row.entrantId,
        ];
    return (row.awards ?? []).flatMap((award) =>
      tickets.map((ticketId) => ({
        awardId: award.id,
        title: award.title,
        rank: row.rank,
        teamName: team && row.nameState === 'shown' ? row.displayName : undefined,
        ticketId,
      })),
    );
  });
}

/** What core would do now, at most: who has no address or was revoked by hand is not known here. */
export type IssuePlan = {
  /** Certificates to make, each with its e-mail: missing ones and those that changed. */
  certificates: number;
  people: number;
  /** Being made already. */
  waiting: number;
  /** Mails of standing certificates that could not be sent. */
  failedMails: number;
  /** Standing ones whose Award the version does not give. */
  revoked: number;
  /** Revoked before and none since: by hand (core leaves it so), or by a version (it gives one). */
  revokedBefore: number;
};

/** The name core gives an account that is being deleted, or an erased guest. */
const DELETED = 'Silinmiş kullanıcı';

const holderKey = (awardId: string, ticketId: string) => `${awardId} ${ticketId}`;

/** `batches`: those of the state with certificates waiting, read with their jobs. */
export function issuePlan(
  state: AwardCertificates,
  result: Result,
  entrants: readonly Entrant[],
  batches: ReadonlyArray<Pick<AwardBatch, 'awardId'> & Pick<CertificateBatch, 'jobs'>>,
): IssuePlan {
  const standing = state.certificates.filter((one) => !one.revokedAt);
  const grants = grantsOf(result, entrants);
  const names = namesOf(entrants);
  // Those of an earlier version are cancelled and asked for anew
  const pending = new Set(
    state.issuedVersion === state.latestVersion
      ? batches.flatMap((batch) =>
          (batch.jobs ?? [])
            .filter((job) => job.status === 'queued' || job.status === 'running')
            .map((job) => holderKey(batch.awardId, job.ticketId)),
        )
      : [],
  );
  const waiting = grants.filter((one) => pending.has(holderKey(one.awardId, one.ticketId)));
  const toMake = grants.filter((grant) => {
    if (pending.has(holderKey(grant.awardId, grant.ticketId))) return false;
    // core compares the same: the title, the place, the team's name and the person's
    const name = names.get(grant.ticketId);
    return !standing.some(
      ({ ticketId, award, recipientName }) =>
        ticketId === grant.ticketId &&
        award.awardId === grant.awardId &&
        award.title === grant.title &&
        (award.rank ?? grant.rank) === grant.rank &&
        (grant.teamName === undefined || (award.teamName ?? '') === grant.teamName) &&
        (name === undefined || name === DELETED || name === recipientName),
    );
  });
  return {
    certificates: toMake.length,
    people: new Set(toMake.map((one) => one.ticketId)).size,
    waiting: waiting.length,
    failedMails: standing.filter((one) => one.mail?.status === 'failed').length,
    revoked: standing.filter(
      ({ ticketId, award }) =>
        !grants.some((one) => one.ticketId === ticketId && one.awardId === award.awardId),
    ).length,
    revokedBefore: toMake.filter((grant) => {
      const theirs = state.certificates.filter(
        (one) => one.ticketId === grant.ticketId && one.award.awardId === grant.awardId,
      );
      return theirs.length > 0 && theirs.every((one) => one.revokedAt);
    }).length,
  };
}

/**
 * The question before asking: how many people get an e-mail, or why they do not yet. `again`: not
 * the first time; core then replaces those of who was renamed too, and who left a team since is
 * not among the names read here.
 */
export function issueQuestion(
  plan: IssuePlan,
  { mailOn, again }: { mailOn: boolean; again: boolean },
): string {
  const { certificates, people, waiting, failedMails, revoked, revokedBefore } = plan;
  return [
    certificates || failedMails || revoked
      ? ''
      : waiting
        ? 'Başka eksik sertifika görünmüyor.'
        : 'Eksik sertifika ya da gidemeyen posta görünmüyor.',
    certificates
      ? `En çok ${people} kişiye ${certificates} sertifika üretilir${mailOn ? ' ve e-postayla gönderilir' : ''}.`
      : '',
    revokedBefore ? 'Elle iptal edilenler verilmez.' : '',
    failedMails
      ? `Gidemeyen ${failedMails} posta ${mailOn ? 'yeniden gönderilir' : 'yeniden sıraya alınır'}.`
      : '',
    mailOn || !(certificates || failedMails)
      ? ''
      : 'Posta kapalı: e-postalar sırada bekler, posta açılınca kendiliğinden gider.',
    waiting ? `Hazırlanmakta olan ${waiting} sertifika ikinci kez üretilmez.` : '',
    revoked ? `Ödülü son sürümde olmayan ${revoked} sertifika iptal edilir.` : '',
    again
      ? `Adını değiştirenlerin sertifikası da yenilenir${mailOn ? ' ve e-postayla gider' : ''}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** What asking did, a line for each number that is not zero. */
export function issueLines(issue: AwardIssue): string[] {
  const lines: [number, string][] = [
    [issue.queued, 'sertifika sıraya alındı.'],
    [issue.pending, 'sertifika zaten hazırlanıyordu.'],
    [issue.unchanged, 'sertifika değişmedi; yeniden gönderilmedi.'],
    [
      issue.withoutRecipient,
      'sertifika verilemedi: sahibinin geçerli bileti, adı ya da adresi yok.',
    ],
    [issue.revokedByHand, 'sertifika elle iptal edildiği için yeniden verilmedi.'],
    [issue.revoked, 'sertifika iptal edildi: ödülü ilan edilen son sürümde yok.'],
    [issue.mailsQueued, 'posta yeniden sıraya alındı.'],
  ];
  const said = lines.filter(([count]) => count > 0).map(([count, text]) => `${count} ${text}`);
  return said.length ? said : ['Verilecek sertifika yok.'];
}

const sameHolder = (one: AwardCertificate, other: AwardCertificate) =>
  one.ticketId === other.ticketId && one.award.awardId === other.award.awardId;

/** The last later certificate of the same Award for the same person: `one` was given anew. */
export const replacementOf = (one: AwardCertificate, all: readonly AwardCertificate[]) =>
  all
    .filter(
      (other) =>
        other.serial !== one.serial &&
        sameHolder(one, other) &&
        Date.parse(other.issuedAt) > Date.parse(one.issuedAt),
    )
    .sort((a, b) => Date.parse(a.issuedAt) - Date.parse(b.issuedAt))
    .at(-1);

/** A certificate that could not be made and still is missing. */
export type AwardFailure = {
  id: string;
  name: string;
  awardId: string;
  /** Being given anew: the one before stands, and asking for the missing ones leaves it. */
  reissue: boolean;
  reason: string;
};

function failureReason(code?: string): string {
  switch (code) {
    case 'invalid_input':
      return 'Kişinin bilgisi ya da şablon uygun değil';
    case 'dependency_not_found':
      return 'Bileti iptal edilmiş ya da kaydı silinmiş';
    case 'certificate_conflict':
      return 'Zaten geçerli bir sertifikası var';
    case 'renderer_unavailable':
    case 'pdf_tools_unavailable':
    case 'certificate_queue_unavailable':
      return 'Sertifika üretimi çalışmıyordu';
    default:
      return 'Üretim sırasında hata oldu';
  }
}

/** Of the failed batches read with their jobs: a job a later certificate made up for is left out. */
export function awardFailures(
  batches: ReadonlyArray<AwardBatch & Pick<CertificateBatch, 'jobs'>>,
  certificates: readonly AwardCertificate[],
  entrants: readonly Entrant[],
): AwardFailure[] {
  const people = namesOf(entrants);
  return batches.flatMap((batch) =>
    (batch.jobs ?? [])
      .filter((job) => job.status === 'failed')
      .flatMap((job) => {
        const theirs = certificates.filter(
          (one) => one.ticketId === job.ticketId && one.award.awardId === batch.awardId,
        );
        if (theirs.some((one) => Date.parse(one.issuedAt) > Date.parse(batch.createdAt))) return [];
        return [
          {
            id: job.id,
            name: theirs[0]?.recipientName ?? people.get(job.ticketId) ?? 'Adı okunamadı',
            awardId: batch.awardId,
            reissue: batch.reason === 'reissue',
            reason: failureReason(job.errorCode),
          },
        ];
      }),
  );
}
