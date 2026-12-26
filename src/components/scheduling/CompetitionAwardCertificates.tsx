'use client';

import { Button, MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import { Ban, Mail, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { RowMenu } from '@/components/chrome/ListPage';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { StatusChip } from '@/components/chrome/StatusChip';
import { ReadFailure, useRead } from '@/components/scheduling/CompetitionAdjustments';
import {
  AwardTemplateList,
  boundTo,
  inheritedLine,
  lacksAward,
  readTemplateChoices,
  templateLine,
} from '@/components/scheduling/CompetitionAwardTemplates';
import { unanswered } from '@/components/scheduling/CompetitionResults';
import { certificatesApi } from '@/lib/api/certificates';
import {
  awardsApi,
  type Award,
  type AwardCertificate,
  type AwardCertificates,
} from '@/lib/api/competition-awards';
import { competitionsApi, type Competition } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import {
  awardFailures,
  issueLines,
  issuePlan,
  issueQuestion,
  replacementOf,
  type AwardFailure,
} from '@/lib/competition-certificates';
import { MAIL_STATUS, mailReason } from '@/lib/certificate-attendance';
import { GIVEN_ALREADY, giveAnew } from '@/lib/certificate-reissue';
import { coreProblemMessage } from '@/lib/core-problems';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** How often the state is read again while certificates are being made or mailed. */
const REFRESH_MS = 10_000;

/** What the reader may do beside issuing, which core's own answer says. */
export type AwardCertificateRights = {
  /** Chooses the Event's certificate template: an Award's too. */
  bindTemplate: boolean;
  revoke: boolean;
};

const isStatus = (err: unknown, status: number) =>
  err instanceof ProblemError && err.status === status;

/** A core without them, or who may not read the event's certificates: nothing is said of them. */
const isUnavailable = (err: unknown) =>
  isStatus(err, 404) ||
  isStatus(err, 403) ||
  (err instanceof ProblemError && err.code === 'certificate_queue_unavailable');

function issueProblem(err: unknown): string {
  if (unanswered(err) && !(err instanceof ProblemError && err.code))
    return 'Yanıt gelmedi; sertifikalar sıraya alınmış olabilir. Yeniden denersen kimseye ikinci kez gönderilmez.';
  if (err instanceof ProblemError) {
    if (err.code === 'result_outdated')
      return 'Bu arada yeni bir sürüm ilan edilmiş; vazgeçip yeniden dene.';
    if (err.code === 'competition_status') return 'İptal edilen yarışmada sertifika verilmez.';
  }
  return coreProblemMessage(err, 'Sertifikalar verilemedi');
}

/** The certificate is not as the question was asked for; nothing was written. */
class CertificateChanged extends Error {}
/** What core has now could not be read before the write; nothing was written. */
class StateUnread extends Error {}

/** Why a write on one certificate did not go through; `pending`: what a 409 without a code means. */
function rowProblem(err: unknown, failure: string, pending?: string): string {
  if (err instanceof CertificateChanged)
    return 'Sertifika bu arada iptal edilmiş; vazgeçip listeye yeniden bak.';
  if (err instanceof StateUnread)
    return 'Sertifikanın son hâli okunamadı; işlem yapılmadı. Yeniden dene.';
  if (unanswered(err) && !(err instanceof ProblemError && err.code))
    return 'Yanıt gelmedi; işlem yapılmış olabilir. Yeniden denersen önce sertifikanın son hâline bakılır.';
  if (pending && err instanceof ProblemError && err.status === 409 && !err.code) return pending;
  return coreProblemMessage(err, failure);
}

/** "3 geçerli · 1 hazırlanıyor · posta: 2 gönderildi, 1 sırada". */
function awardStatus(awardId: string, state: AwardCertificates, failures: AwardFailure[]): string {
  const standing = state.certificates.filter(
    (one) => !one.revokedAt && one.award.awardId === awardId,
  );
  const waiting = state.batches
    .filter((batch) => batch.awardId === awardId)
    .reduce((total, batch) => total + batch.queuedCount, 0);
  const failed = failures.filter((one) => one.awardId === awardId).length;
  const mails = (['sent', 'queued', 'failed'] as const).flatMap((status) => {
    const count = standing.filter((one) => one.mail?.status === status).length;
    return count ? [`${count} ${MAIL_STATUS[status].label.toLocaleLowerCase('tr-TR')}`] : [];
  });
  return [
    standing.length ? `${standing.length} geçerli` : '',
    waiting ? `${waiting} hazırlanıyor` : '',
    failed ? `${failed} üretilemedi` : '',
    mails.length ? `posta: ${mails.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The certificates of the Awards in the last published result: who has one, whether it was
 * mailed, which template they print, and asking core for those that are missing. Nothing where
 * core has none to tell.
 */
export function CompetitionAwardCertificates({
  competition,
  awards: defined,
  rights,
  onStale,
}: {
  competition: Competition;
  /** As last read, archived ones too: a change in them is read here again. */
  awards: Award[];
  rights: AwardCertificateRights;
  /** Reads the competition again: a later version may have been published. */
  onStale: () => Promise<unknown>;
}) {
  const id = competition.id;
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const load = useCallback(() => awardsApi.certificates(id), [id]);
  const { found, error, read, retry, place } = useRead<AwardCertificates>(
    load,
    true,
    competition,
    defined,
  );
  // What asking did, with the version it was asked for: it says nothing of a later one
  const [did, setDid] = useState<{ version: number; lines: string[] } | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  // A second press in the same moment, before the button shows as disabled
  const reading = useRef(false);
  const [open, setOpen] = useState(false);

  const waiting = (found?.batches ?? []).reduce((total, batch) => total + batch.queuedCount, 0);
  const latest = found?.latestVersion;
  const issued = found?.issuedVersion;
  const behind = latest !== undefined && issued !== undefined && issued < latest;
  const running = competition.status !== 'cancelled';
  // The version to ask core for, where this may be asked at all
  const version = found?.canIssue && running ? found.latestVersion : undefined;
  const loadResult = useCallback(() => competitionsApi.result(id, version ?? 0), [id, version]);
  const result = useRead(loadResult, version !== undefined, version);
  /** Whether that version gives an Award to anyone; null until it is read. */
  const gives =
    result.found && result.found.version === version
      ? result.found.rows.some((row) => row.awards?.length)
      : null;

  // The jobs of the batches with failed ones say whose certificate could not be made, and why
  const failedCount = (found?.batches ?? []).reduce((total, batch) => total + batch.failedCount, 0);
  const loadFailures = useCallback(async () => {
    const broken = (found?.batches ?? []).filter((batch) => batch.failedCount > 0);
    const [batches, entrants] = await Promise.all([
      Promise.all(
        broken.map(async (batch) => ({
          ...batch,
          jobs: (await certificatesApi.batch(batch.id)).jobs,
        })),
      ),
      // Only names who has no certificate yet
      competitionsApi.entrants(id).catch(() => []),
    ]);
    return awardFailures(batches, found?.certificates ?? [], entrants);
  }, [id, found]);
  const failures = useRead<AwardFailure[]>(loadFailures, failedCount > 0, found);
  const failed = failedCount ? (failures.found ?? []) : [];

  const mailsGo =
    found?.mailOn &&
    found.certificates.some((one) => !one.revokedAt && one.mail?.status === 'queued');
  const unfinished = waiting > 0 || behind || Boolean(mailsGo);
  useEffect(() => {
    if (!unfinished) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void read();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [unfinished, read]);
  // Someone else published meanwhile: the page around still shows the version before
  const known = competition.latestResult?.version ?? 0;
  useEffect(() => {
    if (latest !== undefined && latest > known) void onStale();
  }, [latest, known, onStale]);

  if (!found) {
    // Who edits the event without reading its certificates still chooses their template
    const counted = defined.filter((one) => !one.archivedAt);
    if (isStatus(error, 403) && rights.bindTemplate && counted.length)
      return <TemplatesOnly competition={competition} awards={counted} />;
    return error && !isUnavailable(error) ? (
      <div ref={place} tabIndex={-1} className="outline-hidden">
        <ObjectCard title="Derece sertifikaları">
          <ReadFailure
            message={coreProblemMessage(error, 'Derece sertifikaları yüklenemedi')}
            onRetry={retry}
          />
        </ObjectCard>
      </div>
    ) : null;
  }
  const { certificates, awards, mailOn } = found;
  if (!certificates.length && !awards.length) return null;
  const active = certificates.filter((one) => !one.revokedAt);
  const again = issued !== undefined;
  const canIssue = found.canIssue && running;

  /** Counts who gets what by what core has now, not by what was on the page, then asks. */
  async function askIssue() {
    if (reading.current) return;
    reading.current = true;
    setAsking(true);
    setAskError(null);
    setDid(null);
    try {
      const now = await awardsApi.certificates(id);
      const asked = now.latestVersion;
      if (asked === undefined) {
        await Promise.all([read(), onStale()]);
        return;
      }
      const [published, entrants, making] = await Promise.all([
        competitionsApi.result(id, asked),
        competitionsApi.entrantsNow(id),
        // Whose certificate is being made already
        Promise.all(
          now.batches
            .filter((batch) => batch.queuedCount > 0)
            .map(async ({ id: batchId, awardId }) => ({
              awardId,
              jobs: (await certificatesApi.batch(batchId)).jobs,
            })),
        ),
      ]);
      const first = now.issuedVersion === undefined;
      const plan = issuePlan(now, published, entrants, making);
      if (asked !== latest) void Promise.all([read(), onStale()]);
      confirm({
        title: first
          ? `Sürüm ${asked} için derece sertifikaları üretilip gönderilsin mi?`
          : 'Eksik derece sertifikaları üretilip gönderilsin mi?',
        description: [
          issueQuestion(plan, { mailOn: now.mailOn, again: !first }),
          first
            ? 'Sonraki sürümlerde yeniden sorulmaz: yeni ödül alanın sertifikası kendiliğinden e-postayla gider, değişen yenilenir ve postayla gider, ödülü kalmayanınki iptal edilir.'
            : '',
          competition.unpublishedChanges ? 'İlan edilmemiş değişiklikler sertifikaya girmez.' : '',
        ]
          .filter(Boolean)
          .join(' '),
        actionLabel: 'Üret ve gönder',
        destructive: false,
        failure: issueProblem,
        onConfirm: async () => {
          try {
            const answer = await awardsApi.issueCertificates(id, asked);
            setDid({ version: asked, lines: issueLines(answer) });
            notify.success(
              answer.queued ? `${answer.queued} sertifika sıraya alındı` : 'Yeni sertifika yok',
            );
            await read();
          } catch (err) {
            await Promise.all([read(), onStale()]);
            throw err;
          }
        },
      });
    } catch {
      setAskError('Kime gideceği okunamadı; hiçbir şey gönderilmedi. Yeniden dene.');
    } finally {
      reading.current = false;
      setAsking(false);
    }
  }

  /**
   * A write on one certificate, after reading what core has now: a request whose answer was lost
   * may have gone through, and giving a certificate anew twice mails twice.
   */
  async function writeOne(
    one: AwardCertificate,
    {
      isDone,
      write,
      done,
    }: {
      /** Whether core has it done already; throws when it must not be done any more. */
      isDone: (now: AwardCertificate | undefined, all: AwardCertificate[]) => boolean;
      /** What it did, when that is not `done`. */
      write: () => Promise<string | void>;
      done: string;
    },
  ) {
    setDid(null);
    try {
      let all: AwardCertificate[];
      try {
        all = (await awardsApi.certificates(id)).certificates;
      } catch {
        throw new StateUnread();
      }
      const now = all.find((other) => other.serial === one.serial);
      const did = isDone(now, all) ? undefined : await write();
      notify.success(did ?? done);
    } finally {
      await read();
    }
  }

  function askReissue(one: AwardCertificate) {
    confirm({
      title: `${one.recipientName}: "${one.award.title}" sertifikası yeniden verilsin mi?`,
      description: [
        'Son ilan edilen sürümün bilgileri ve şimdiki şablonla, yeni kodla basılır.',
        one.revokedAt ? '' : 'Eskisi iptal edilir.',
        mailOn ? 'Kişiye yeniden e-posta gider.' : 'Posta kapalı: e-postası posta açılınca gider.',
      ]
        .filter(Boolean)
        .join(' '),
      actionLabel: 'Yeniden ver',
      destructive: false,
      failure: (err) => rowProblem(err, 'Sertifika yeniden verilemedi'),
      onConfirm: () =>
        writeOne(one, {
          isDone: (now, all) => {
            const later = replacementOf(one, all);
            if (later?.revokedAt) throw new CertificateChanged();
            if (later) return true;
            if (now?.revokedAt && !one.revokedAt) throw new CertificateChanged();
            return false;
          },
          write: async () => {
            const outcome = await giveAnew(one.serial);
            return outcome === 'queued'
              ? `${one.recipientName}: sertifika yeniden sıraya alındı`
              : `${one.recipientName}: ${GIVEN_ALREADY[outcome]}`;
          },
          done: `${one.recipientName}: yeni sertifikası zaten verildi`,
        }),
    });
  }

  function askResend(one: AwardCertificate) {
    // One per question: asked again after a lost answer, it is still one mail
    const key = crypto.randomUUID();
    confirm({
      title: `${one.recipientName}: sertifika postası yeniden gönderilsin mi?`,
      description: mailOn
        ? 'Sertifika değişmez.'
        : 'Sertifika değişmez. Posta kapalı: e-posta açılınca gider.',
      actionLabel: 'Postayı gönder',
      destructive: false,
      failure: (err) =>
        rowProblem(err, 'Posta gönderilemedi', 'Sertifika iptal edilmiş; postası gönderilmez.'),
      onConfirm: () =>
        writeOne(one, {
          isDone: (now) =>
            now?.mail?.status === 'queued' ||
            (now?.mail?.status === 'sent' && now.mail.sentAt !== one.mail?.sentAt),
          write: async () => {
            await certificatesApi.resendMail(one.serial, key);
          },
          done: `${one.recipientName}: posta sıraya alındı`,
        }),
    });
  }

  function askRevoke(one: AwardCertificate) {
    // Whose it is, is not in the list: core cancels the one that waits for this certificate
    const reissuing = found?.batches.some(
      (batch) =>
        batch.reason === 'reissue' && batch.awardId === one.award.awardId && batch.queuedCount > 0,
    );
    confirm({
      title: `${one.recipientName}: "${one.award.title}" sertifikası iptal edilsin mi?`,
      description: [
        'Doğrulama sayfası "iptal edildi" gösterir, bekleyen e-postası gitmez.',
        `Kişiye iptal bildirimi gidebilir${canIssue ? '; 10 dakika içinde yeniden verirsen gitmez' : ''}.`,
        reissuing ? 'Yeniden verilmesi sıradaysa o da iptal olur.' : '',
        `Kendiliğinden yeniden verilmez${canIssue ? '; gerekirse satırından Yeniden ver' : ''}.`,
      ]
        .filter(Boolean)
        .join(' '),
      actionLabel: 'Sertifikayı iptal et',
      // Its menu goes away when nothing is left to do with it
      focusAfter: canIssue ? undefined : () => place.current,
      failure: (err) => rowProblem(err, 'Sertifika iptal edilemedi'),
      onConfirm: () =>
        writeOne(one, {
          isDone: (now) => Boolean(now?.revokedAt),
          write: () => certificatesApi.revoke(one.serial),
          done: `${one.recipientName}: sertifika iptal edildi`,
        }),
    });
  }

  return (
    <div ref={place} tabIndex={-1} className="outline-hidden">
      <ObjectCard
        title="Derece sertifikaları"
        action={
          version !== undefined && gives ? (
            <Button
              className={cn('shrink-0', BUTTON_TEXT)}
              size="sm"
              variant={again ? 'outline' : 'primary'}
              focusableWhenDisabled
              disabled={asking}
              onClick={() => void askIssue()}
            >
              {again ? 'Eksikleri gönder…' : 'Üret ve gönder…'}
            </Button>
          ) : undefined
        }
      >
        {error ? (
          <ReadFailure
            message={coreProblemMessage(error, 'Derece sertifikaları yenilenemedi')}
            onRetry={retry}
          />
        ) : null}
        {askError ? <DrawerProblem>{askError}</DrawerProblem> : null}
        {result.error && gives === null ? (
          <ReadFailure
            message={coreProblemMessage(result.error, 'İlan edilen sonuç yüklenemedi')}
            onRetry={result.retry}
          />
        ) : null}
        <div
          ref={result.place}
          tabIndex={-1}
          className={cn('text-secondary-foreground space-y-1 outline-hidden', TEXT_SECONDARY)}
        >
          <p>
            {latest === undefined
              ? 'Sonuç ilan edilince verilir.'
              : !again
                ? 'Henüz verilmedi.'
                : behind
                  ? `Sürüm ${latest} ilan edildi; sertifikalar henüz sürüm ${issued} sonucuna göre.`
                  : `Sürüm ${issued} sonucuna göre.`}
          </p>
          {behind && running ? (
            <p>
              Birazdan kendiliğinden yeni sürüme geçer: yeni ödül alanınki ve değişen e-postayla
              gider, ödülü kalmayanınki iptal edilir.
            </p>
          ) : null}
          {gives === false ? (
            <p>İlan edilen sonuçta ödül yok. Ödülleri tanımlayıp yeni sürüm ilan et.</p>
          ) : null}
          {again ? (
            <p className="tabular-nums">
              {[
                `${active.length} geçerli`,
                waiting ? `${waiting} hazırlanıyor` : '',
                certificates.length > active.length
                  ? `${certificates.length - active.length} iptal`
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          ) : null}
          {mailOn || latest === undefined ? null : (
            <p>Derece sertifikası postası kapalı; açılınca bekleyenler gönderilir.</p>
          )}
        </div>
        {did && did.version === latest ? (
          <ul aria-label="Gönderimin sonucu" className="text-foreground text-sm">
            {did.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}
        {failedCount ? (
          <Failures
            count={failedCount}
            failures={failures.found ?? null}
            titleOf={(awardId) => awards.find((one) => one.awardId === awardId)?.title}
            canIssue={canIssue}
            error={failures.error}
            onRetry={failures.retry}
            place={failures.place}
          />
        ) : null}
        {awards.length ? (
          <AwardTemplateList
            competition={competition}
            rows={awards.map((award) => ({
              awardId: award.awardId,
              title: award.title,
              line: templateLine(award.templateName, award.source),
              status: awardStatus(award.awardId, found, failed),
            }))}
            canBind={rights.bindTemplate && running}
            onChanged={read}
          />
        ) : null}
        {certificates.length ? (
          <section aria-label="Verilen sertifikalar" className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-foreground text-sm font-semibold">
                Verilen sertifikalar
                <span className="text-subtle-foreground ml-1 font-normal tabular-nums">
                  {certificates.length}
                </span>
              </h3>
              <button
                type="button"
                className="text-skylab-300 text-[13px]/5 hover:underline"
                aria-expanded={open}
                onClick={() => setOpen((shown) => !shown)}
              >
                {open ? 'Gizle' : 'Göster'}
              </button>
            </div>
            {open ? (
              <ul className="divide-border-subtle divide-y">
                {certificates.map((one) => {
                  const replaced = Boolean(replacementOf(one, certificates));
                  return (
                    <CertificateRow
                      key={one.serial}
                      certificate={one}
                      replaced={replaced}
                      onReissue={
                        canIssue && !replaced && (one.revokedAt || rights.revoke)
                          ? askReissue
                          : undefined
                      }
                      onResend={
                        found.canIssue &&
                        !one.revokedAt &&
                        (one.mail?.status === 'sent' || one.mail?.status === 'failed')
                          ? askResend
                          : undefined
                      }
                      onRevoke={rights.revoke && !one.revokedAt ? askRevoke : undefined}
                    />
                  );
                })}
              </ul>
            ) : null}
          </section>
        ) : null}
      </ObjectCard>
      {dialog}
    </div>
  );
}

/** The card of who may choose the templates but not read the certificates. */
function TemplatesOnly({ competition, awards }: { competition: Competition; awards: Award[] }) {
  const load = useCallback(() => readTemplateChoices(competition.eventId), [competition.eventId]);
  const { found, error, read, retry, place } = useRead(load, true, competition);
  const line = (awardId: string) => {
    if (!found) return '';
    for (const [scope, key] of [
      ['award', awardId],
      ['competition', competition.id],
    ] as const) {
      const id = boundTo(found.bindings, scope, key);
      // One whose latest version has lost the Award's layer is passed over, as core does
      if (!id || lacksAward(id, found.templates)) continue;
      const name = [...found.choices, found.clubAward].find((one) => one.id === id)?.name;
      return templateLine(name, scope);
    }
    return inheritedLine(found);
  };
  return (
    <div ref={place} tabIndex={-1} className="outline-hidden">
      <ObjectCard title="Derece sertifikaları">
        {error ? (
          <ReadFailure
            message={coreProblemMessage(error, 'Şablonlar yüklenemedi')}
            onRetry={retry}
          />
        ) : null}
        <AwardTemplateList
          competition={competition}
          rows={awards.map(({ id, title }) => ({ awardId: id, title, line: line(id) }))}
          canBind={competition.status !== 'cancelled'}
          onChanged={read}
        />
      </ObjectCard>
    </div>
  );
}

/** Whose certificate could not be made, and why; the number alone until that is read. */
function Failures({
  count,
  failures,
  titleOf,
  canIssue,
  error,
  onRetry,
  place,
}: {
  count: number;
  failures: AwardFailure[] | null;
  titleOf: (awardId: string) => string | undefined;
  canIssue: boolean;
  error: unknown;
  onRetry: () => void;
  place: RefObject<HTMLDivElement | null>;
}) {
  if (failures && !failures.length) return null;
  return (
    <div ref={place} tabIndex={-1} className="space-y-1 text-sm outline-hidden">
      <p className={cn('text-destructive', TEXT_SECONDARY)}>
        {failures?.length ?? count} sertifika üretilemedi.
        {canIssue && failures?.some((one) => !one.reissue)
          ? ' Eksikleri gönder ile yeniden denenir.'
          : ''}
      </p>
      {error ? (
        <ReadFailure
          message={coreProblemMessage(error, 'Kimin sertifikası olduğu okunamadı')}
          onRetry={onRetry}
        />
      ) : null}
      {failures ? (
        <ul aria-label="Üretilemeyen sertifikalar" className="divide-border-subtle divide-y">
          {failures.map((one) => (
            <li key={one.id} className="py-2 break-words">
              <p className="text-foreground">{one.name}</p>
              <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                {[titleOf(one.awardId), one.reason].filter(Boolean).join(' · ')}
              </p>
              {one.reissue && canIssue ? (
                <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                  Yeniden verilirken oldu; sertifikanın satırından yeniden dene.
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

type OnCertificate = (certificate: AwardCertificate) => void;

function CertificateRow({
  certificate,
  replaced,
  onReissue,
  onResend,
  onRevoke,
}: {
  certificate: AwardCertificate;
  /** A later one was given in its place. */
  replaced: boolean;
  /** Left out where the reader may not, or there is nothing to do. */
  onReissue?: OnCertificate;
  onResend?: OnCertificate;
  onRevoke?: OnCertificate;
}) {
  const { recipientName, award, revokedAt, mail } = certificate;
  const reason = mail ? mailReason(mail) : null;
  return (
    <li className="flex items-center gap-3 py-2 text-sm">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-48 break-words">
          <p className={revokedAt ? 'text-subtle-foreground' : 'text-foreground'}>
            {recipientName}
          </p>
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
            {[award.title, award.rank ? `${award.rank}. derece` : '', award.teamName]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {revokedAt ? (
          <StatusChip
            kind={replaced ? 'ended' : 'cancelled'}
            label={replaced ? 'Yenisi verildi' : 'İptal'}
          />
        ) : mail ? (
          <span className={cn('text-subtle-foreground flex items-center gap-2', TEXT_SECONDARY)}>
            {reason}
            <StatusChip
              kind={MAIL_STATUS[mail.status].kind}
              label={`Posta: ${MAIL_STATUS[mail.status].label.toLocaleLowerCase('tr-TR')}`}
            />
          </span>
        ) : null}
      </div>
      {onReissue || onResend || onRevoke ? (
        <RowMenu rowName={`${recipientName}, ${award.title}`}>
          {onResend ? (
            <MenuItem icon={Mail} onClick={() => onResend(certificate)}>
              Postayı yeniden gönder…
            </MenuItem>
          ) : null}
          {onReissue ? (
            <MenuItem icon={RotateCcw} onClick={() => onReissue(certificate)}>
              Yeniden ver…
            </MenuItem>
          ) : null}
          {onRevoke ? (
            <MenuItem icon={Ban} destructive onClick={() => onRevoke(certificate)}>
              İptal et…
            </MenuItem>
          ) : null}
        </RowMenu>
      ) : null}
    </li>
  );
}
