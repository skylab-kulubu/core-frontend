'use client';

import { Button, cn } from '@skylab-kulubu/skylcn-ui';
import { useCallback, useEffect, useState } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { StatusChip } from '@/components/chrome/StatusChip';
import { ReadFailure, useRead } from '@/components/scheduling/CompetitionAdjustments';
import { unanswered } from '@/components/scheduling/CompetitionResults';
import { MAIL_STATUS, mailReason } from '@/lib/certificate-attendance';
import {
  awardsApi,
  type AwardCertificate,
  type AwardCertificates,
  type AwardIssue,
} from '@/lib/api/competition-awards';
import { competitionsApi, type Competition } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { saveBlob } from '@/lib/api/exports';
import { coreProblemMessage } from '@/lib/core-problems';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** How often the state is read again while certificates are being made. */
const REFRESH_MS = 10_000;

const TEMPLATE_SOURCES: Record<string, string> = {
  award: 'ödülün şablonu',
  competition: 'yarışmanın şablonu',
  event: 'etkinliğin şablonu',
  ownerTeam: 'ekibin şablonu',
  clubDefault: 'kulübün şablonu',
};

/** A core without them, or who may not read the event's certificates: nothing is said of them. */
const isUnavailable = (err: unknown) =>
  err instanceof ProblemError &&
  (err.status === 404 || err.status === 403 || err.code === 'certificate_queue_unavailable');

function issueProblem(err: unknown): string {
  if (unanswered(err) && !(err instanceof ProblemError && err.code))
    return 'Yanıt gelmedi; sertifikalar sıraya alınmış olabilir. Durumu denetle.';
  if (err instanceof ProblemError) {
    if (err.code === 'result_outdated')
      return 'Bu arada yeni bir sürüm ilan edilmiş; vazgeçip yeniden dene.';
    if (err.code === 'competition_status') return 'İptal edilen yarışmada sertifika verilmez.';
  }
  return coreProblemMessage(err, 'Sertifikalar verilemedi');
}

/** What asking for the certificates did besides those it queued. */
function issueNotes(issue: AwardIssue): string[] {
  return [
    issue.withoutRecipient
      ? `${issue.withoutRecipient} sertifika verilemedi: sahibinin geçerli bileti, adı ya da adresi yok.`
      : '',
    issue.revokedByHand
      ? `${issue.revokedByHand} sertifika elle iptal edildiği için yeniden verilmedi.`
      : '',
    issue.revoked
      ? `${issue.revoked} sertifika iptal edildi: ödülü ilan edilen son sürümde yok.`
      : '',
    issue.mailsQueued ? `${issue.mailsQueued} posta yeniden sıraya alındı.` : '',
  ].filter(Boolean);
}

/**
 * The certificates of the Awards in the last published result: who has one, whether it was
 * mailed, and asking core for those that are missing. Nothing where core has none to tell.
 */
export function CompetitionAwardCertificates({
  competition,
  onStale,
}: {
  competition: Competition;
  /** Reads the competition again: a later version may have been published. */
  onStale: () => Promise<unknown>;
}) {
  const id = competition.id;
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const load = useCallback(() => awardsApi.certificates(id), [id]);
  const { found, error, read, retry, place } = useRead<AwardCertificates>(load, true, competition);
  const [notes, setNotes] = useState<string[]>([]);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const sum = (count: 'queuedCount' | 'failedCount') =>
    (found?.batches ?? []).reduce((total, batch) => total + batch[count], 0);
  const waiting = sum('queuedCount');
  const failed = sum('failedCount');
  const latest = found?.latestVersion;
  const issued = found?.issuedVersion;
  const behind = latest !== undefined && issued !== undefined && issued < latest;
  // The version to ask core for, where this may be asked at all
  const version =
    found?.canIssue && competition.status !== 'cancelled' ? found.latestVersion : undefined;
  const loadResult = useCallback(() => competitionsApi.result(id, version ?? 0), [id, version]);
  const result = useRead(loadResult, version !== undefined, version);
  /** Whether that version gives an Award to anyone; null until it is read. */
  const gives =
    result.found && result.found.version === version
      ? result.found.rows.some((row) => row.awards?.length)
      : null;
  const unfinished = waiting > 0 || behind;
  useEffect(() => {
    if (!unfinished) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void read();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [unfinished, read]);

  if (!found) {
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

  function askIssue(version: number) {
    confirm({
      title: again
        ? 'Eksik derece sertifikaları verilsin mi?'
        : `Sürüm ${version} için derece sertifikaları verilsin mi?`,
      description: [
        again
          ? 'Eksik ve üretilemeyen sertifikalar yeniden sıraya alınır, gidemeyen postalar yeniden gönderilir.'
          : 'Her ödül için alana, takımda her üyeye bir sertifika üretilir ve e-postayla gönderilir. Sonraki sürümlerde yeniden sorulmaz: yeni ödül alanın sertifikası ve e-postası kendiliğinden gider, ödülü kalmayanınki iptal edilir, değişen yenilenir.',
        competition.unpublishedChanges ? 'İlan edilmemiş değişiklikler sertifikaya girmez.' : '',
      ]
        .filter(Boolean)
        .join(' '),
      actionLabel: 'Sertifikaları ver',
      destructive: false,
      failure: issueProblem,
      onConfirm: async () => {
        setNotes([]);
        try {
          const issue = await awardsApi.issueCertificates(id, version);
          setNotes(issueNotes(issue));
          notify.success(
            issue.queued ? `${issue.queued} sertifika sıraya alındı` : 'Yeni sertifika yok',
          );
          await read();
        } catch (err) {
          await Promise.all([read(), onStale()]);
          throw err;
        }
      },
    });
  }

  async function preview(awardId: string, title: string) {
    if (previewing) return;
    // A tab opened before the request keeps the browser from taking it for a pop-up
    const view = window.open('', '_blank');
    setPreviewing(awardId);
    setPreviewError(null);
    try {
      const pdf = await awardsApi.previewCertificate(id, awardId);
      if (view) {
        const url = URL.createObjectURL(pdf);
        view.opener = null;
        view.location.href = url;
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else saveBlob(pdf, `${title}.pdf`);
    } catch (err) {
      view?.close();
      setPreviewError(`${title}: ${coreProblemMessage(err, 'Önizleme üretilemedi')}`);
    } finally {
      setPreviewing(null);
    }
  }

  return (
    <div ref={place} tabIndex={-1} className="outline-hidden">
      <ObjectCard
        title="Derece sertifikaları"
        action={
          version !== undefined && gives ? (
            <Button
              className={BUTTON_TEXT}
              size="sm"
              variant={again ? 'outline' : 'primary'}
              onClick={() => askIssue(version)}
            >
              {again ? 'Eksikleri ver…' : 'Sertifikaları ver…'}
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
          {failed ? <p className="text-destructive">{failed} sertifika üretilemedi.</p> : null}
          {mailOn || latest === undefined ? null : (
            <p>Derece sertifikası postası kapalı; açılınca bekleyenler gönderilir.</p>
          )}
        </div>
        {notes.length ? (
          <ul aria-label="Verilmeyenler ve değişenler" className="text-foreground text-sm">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
        {previewError ? (
          <p role="alert" className="text-destructive text-sm break-words">
            {previewError}
          </p>
        ) : null}
        {awards.length ? (
          <ul aria-label="Sertifika şablonları" className="divide-border-subtle divide-y">
            {awards.map((award) => (
              <li key={award.awardId} className="flex min-h-11 items-center gap-3 py-2 text-sm">
                <div className="min-w-0 flex-1 break-words">
                  <p className="text-foreground">{award.title}</p>
                  <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                    {[award.templateName, TEMPLATE_SOURCES[award.source]]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <Button
                  className={cn('shrink-0', BUTTON_TEXT)}
                  size="sm"
                  variant="outline"
                  focusableWhenDisabled
                  disabled={previewing !== null}
                  aria-label={`${award.title}: sertifikayı önizle`}
                  onClick={() => void preview(award.awardId, award.title)}
                >
                  {previewing === award.awardId ? 'Hazırlanıyor…' : 'Önizle'}
                </Button>
              </li>
            ))}
          </ul>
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
                {certificates.map((one) => (
                  <CertificateRow key={one.serial} certificate={one} />
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}
      </ObjectCard>
      {dialog}
    </div>
  );
}

function CertificateRow({ certificate }: { certificate: AwardCertificate }) {
  const { recipientName, award, revokedAt, mail } = certificate;
  const reason = mail ? mailReason(mail) : null;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
      <div className="min-w-0 flex-1 basis-48 break-words">
        <p className={revokedAt ? 'text-subtle-foreground' : 'text-foreground'}>{recipientName}</p>
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          {[award.title, award.rank ? `${award.rank}. derece` : '', award.teamName]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      {revokedAt ? (
        <StatusChip kind="cancelled" label="İptal" />
      ) : mail ? (
        <span className={cn('text-subtle-foreground flex items-center gap-2', TEXT_SECONDARY)}>
          {reason}
          <StatusChip
            kind={MAIL_STATUS[mail.status].kind}
            label={`Posta: ${MAIL_STATUS[mail.status].label.toLocaleLowerCase('tr-TR')}`}
          />
        </span>
      ) : null}
    </li>
  );
}
