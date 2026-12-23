'use client';

import { Button, cn } from '@skylab-kulubu/skylcn-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { templateKind, TemplateOptions } from '@/components/certificates/EventTemplateRow';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { ReadFailure, useRead } from '@/components/scheduling/CompetitionAdjustments';
import { unanswered } from '@/components/scheduling/CompetitionResults';
import {
  certificatesApi,
  type CertificateTemplate,
  type CertificateTemplateBinding,
} from '@/lib/api/certificates';
import { awardsApi } from '@/lib/api/competition-awards';
import type { Competition } from '@/lib/api/competitions';
import { saveBlob } from '@/lib/api/exports';
import { AWARD_TEMPLATE_ID } from '@/lib/certificate-layout';
import { coreProblemMessage } from '@/lib/core-problems';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

const TEMPLATE_SOURCES: Record<string, string> = {
  award: 'ödülün şablonu',
  competition: 'yarışmanın şablonu',
  event: 'etkinliğin şablonu',
  ownerTeam: 'ekibin şablonu',
  clubDefault: 'kulübün şablonu',
};

/** "Derece · yarışmanın şablonu": a template and where it was chosen. */
export const templateLine = (name: string | undefined, source: string) =>
  [name, TEMPLATE_SOURCES[source]].filter(Boolean).join(' · ');

/** What a template is chosen for. */
type Target = { scope: 'award' | 'competition'; key: string; title: string };

/** What is chosen where, and what may be: for who may choose the Event's template too. */
export async function readTemplateChoices(eventId: string) {
  const [{ choices, resolution }, bindings, templates] = await Promise.all([
    certificatesApi.eventTemplate(eventId),
    certificatesApi.bindings(),
    // Only says which of them print an Award; core refuses the others anyway
    certificatesApi.templates().catch((): CertificateTemplate[] => []),
  ]);
  const club = templates.find((one) => one.id === AWARD_TEMPLATE_ID);
  // core leaves it out of the choices, which are an Event's, but takes it for an Award
  const clubAward = {
    id: AWARD_TEMPLATE_ID,
    name: club?.name ?? 'SKY LAB Varsayılan Derece Sertifikası',
    ownerTeam: '',
    system: true,
    version: club?.publishedVersion?.version,
  };
  return { choices, clubAward, resolution, bindings, templates };
}

/**
 * What an Award without a template of its own or of the Competition prints. core goes on to the
 * next where the Event's or the team's has no Award layer, which is not always known here.
 */
export function inheritedLine({
  resolution,
  templates,
}: Pick<Awaited<ReturnType<typeof readTemplateChoices>>, 'resolution' | 'templates'>) {
  if (!resolution) return 'Varsayılan şablon';
  const { template, version, source } = resolution;
  // Who may not read the template is told an empty layout
  const elements = (version.layout as { elements?: Array<{ kind: string }> | null } | undefined)
    ?.elements;
  const prints = elements?.length
    ? elements.some((one) => one.kind === 'awardTitle')
    : lacksAward(template.id, templates)
      ? false
      : undefined;
  if (prints) return templateLine(template.name, source);
  if (source === 'clubDefault' || (source === 'ownerTeam' && prints === false))
    return 'Varsayılan şablon';
  return 'Şablon seçilmedi';
}

export const boundTo = (
  bindings: readonly CertificateTemplateBinding[],
  scope: Target['scope'],
  key: string,
) => bindings.find((one) => one.scope === scope && one.scopeKey === key)?.templateId;

/** Whether the template surely lacks the layer an Award certificate must have. */
export const lacksAward = (id: string, templates: readonly CertificateTemplate[]) => {
  const elements = templates.find((one) => one.id === id)?.publishedVersion?.layout.elements;
  return Boolean(elements && !elements.some((one) => one.kind === 'awardTitle'));
};

/** The template each Award's certificates print, a sample of each, and choosing another. */
export function AwardTemplateList({
  competition,
  rows,
  canBind,
  onChanged,
}: {
  competition: Competition;
  rows: Array<{ awardId: string; title: string; line: string; status?: string }>;
  canBind: boolean;
  /** Reads what is shown of the templates again. */
  onChanged: () => Promise<unknown>;
}) {
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<Target | null>(null);

  async function preview(awardId: string, title: string) {
    if (previewing) return;
    // A tab opened before the request keeps the browser from taking it for a pop-up
    const view = window.open('', '_blank');
    setPreviewing(awardId);
    setError(null);
    try {
      const pdf = await awardsApi.previewCertificate(competition.id, awardId);
      if (view) {
        const url = URL.createObjectURL(pdf);
        view.opener = null;
        view.location.href = url;
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else saveBlob(pdf, `${title}.pdf`);
    } catch (err) {
      view?.close();
      setError(`${title}: ${coreProblemMessage(err, 'Önizleme üretilemedi')}`);
    } finally {
      setPreviewing(null);
    }
  }

  return (
    <section aria-label="Şablonlar" className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-foreground text-sm font-semibold">Şablonlar</h3>
        {canBind ? (
          <Button
            className={cn('shrink-0', BUTTON_TEXT)}
            size="sm"
            variant="ghost"
            aria-label="Hepsi için seç: bütün ödüllerin şablonu"
            onClick={() =>
              setTarget({ scope: 'competition', key: competition.id, title: 'Bütün ödüller' })
            }
          >
            Hepsi için seç…
          </Button>
        ) : null}
      </div>
      {error ? <DrawerProblem>{error}</DrawerProblem> : null}
      <ul aria-label="Sertifika şablonları" className="divide-border-subtle divide-y">
        {rows.map((award) => (
          <li
            key={award.awardId}
            className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 py-2 text-sm"
          >
            <div className="min-w-0 flex-1 basis-48 break-words">
              <p className="text-foreground">{award.title}</p>
              <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>{award.line}</p>
              {award.status ? (
                <p className={cn('text-secondary-foreground tabular-nums', TEXT_SECONDARY)}>
                  {award.status}
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 gap-2">
              {canBind ? (
                <Button
                  className={BUTTON_TEXT}
                  size="sm"
                  variant="outline"
                  aria-label={`${award.title}: şablon seç`}
                  onClick={() =>
                    setTarget({ scope: 'award', key: award.awardId, title: award.title })
                  }
                >
                  Şablon…
                </Button>
              ) : null}
              <Button
                className={BUTTON_TEXT}
                size="sm"
                variant="outline"
                focusableWhenDisabled
                disabled={previewing !== null}
                aria-label={`${award.title}: sertifikayı önizle`}
                onClick={() => void preview(award.awardId, award.title)}
              >
                {previewing === award.awardId ? 'Hazırlanıyor…' : 'Önizle'}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {canBind ? (
        <TemplateDrawer
          eventId={competition.eventId}
          target={target}
          onClose={() => setTarget(null)}
          onChanged={onChanged}
          onLateFailure={setError}
        />
      ) : null}
    </section>
  );
}

/** Chooses the published template of one Award, or of every Award without its own. */
function TemplateDrawer({
  eventId,
  target,
  onClose,
  onChanged,
  onLateFailure,
}: {
  eventId: string;
  /** Null: closed. */
  target: Target | null;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
  /** A choice that failed after its drawer was closed: said on the page. */
  onLateFailure: (message: string) => void;
}) {
  const notify = useNotify();
  // What the drawer was opened for stays in it while it closes
  const [shown, setShown] = useState(target);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // A second press in the same moment, before the buttons show as disabled
  const sending = useRef(false);
  // One opening of the drawer: an answer that comes after it changes nothing in the next one
  const opening = useRef(0);
  useEffect(
    () => () => {
      opening.current += 1;
      sending.current = false;
    },
    [target],
  );
  if (target && target !== shown) {
    setShown(target);
    setPicked(null);
    setError(null);
    setSaving(false);
  }
  const load = useCallback(() => readTemplateChoices(eventId), [eventId]);
  const {
    found,
    fresh,
    error: unread,
    read,
    retry,
    place,
  } = useRead(load, target !== null, target);
  // What was read for the target before may have changed since
  const known = fresh || saving ? found : null;
  const bound = known && shown ? boundTo(known.bindings, shown.scope, shown.key) : undefined;
  const whole = shown?.scope === 'competition';
  const choices = known ? [...(whole ? [] : [known.clubAward]), ...known.choices] : [];
  const rows = choices.map((choice) => {
    const lacks = lacksAward(choice.id, known?.templates ?? []);
    return {
      id: choice.id,
      name: choice.name,
      line: lacks
        ? '"Ödül adı" katmanı yok'
        : [templateKind(choice), choice.version ? `v${choice.version}` : '']
            .filter(Boolean)
            .join(' · '),
      disabled: lacks,
    };
  });
  const value = picked ?? bound ?? '';

  async function save(write: () => Promise<unknown>, done: string) {
    if (sending.current || !shown) return;
    const turn = opening.current;
    const here = () => turn === opening.current;
    sending.current = true;
    setSaving(true);
    setError(null);
    try {
      await write();
      notify.success(done);
      if (here()) onClose();
      void onChanged();
    } catch (err) {
      // What core has now first, then why
      await Promise.all([onChanged(), here() ? read() : null]);
      const why = unanswered(err)
        ? 'Yanıt gelmedi; şablon değişmiş olabilir. Yeniden deneyebilirsin.'
        : coreProblemMessage(err, 'Şablon seçilemedi');
      if (here()) setError(why);
      else onLateFailure(`${shown.title}: ${why}`);
    } finally {
      if (here()) {
        sending.current = false;
        setSaving(false);
      }
    }
  }

  return (
    <Drawer
      open={target !== null}
      onClose={onClose}
      title={`${shown?.title ?? 'Ödül'}: sertifika şablonu`}
    >
      <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
        {whole ? 'Kendi şablonu seçilmemiş ödüllerde kullanılır. ' : ''}
        Verilmiş sertifikalar değişmez; bundan sonra verilenler bu şablonla basılır.
      </p>
      <div ref={place} tabIndex={-1} className="space-y-3 outline-hidden">
        {unread ? (
          <ReadFailure
            message={coreProblemMessage(unread, 'Şablonlar yüklenemedi')}
            onRetry={retry}
          />
        ) : known === null ? (
          <PageSkeleton variant="list" />
        ) : (
          <fieldset className="space-y-2">
            <legend className="sr-only">Yayınlanmış şablon</legend>
            <TemplateOptions
              name="award-template"
              rows={rows}
              value={value}
              onChange={(id) => {
                setPicked(id);
                setError(null);
              }}
            />
            {rows.some((row) => !row.disabled) ? null : (
              <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                Seçilecek şablon yok. Şablon düzenleyicisinde &quot;Ödül adı&quot; katmanı olan bir
                şablon yayınla.
              </p>
            )}
          </fieldset>
        )}
      </div>
      {error ? <DrawerProblem>{error}</DrawerProblem> : null}
      <div className="flex flex-wrap gap-2">
        <SaveButton
          type="button"
          focusableWhenDisabled
          disabled={saving || !known || !value || value === bound}
          onClick={() =>
            void save(
              () =>
                certificatesApi.setBinding({
                  scope: shown!.scope,
                  scopeKey: shown!.key,
                  templateId: value,
                }),
              whole ? 'Yarışmanın şablonu seçildi' : `${shown!.title}: şablonu seçildi`,
            )
          }
        >
          {saving ? 'Kaydediliyor…' : 'Uygula'}
        </SaveButton>
        {bound ? (
          <Button
            className={BUTTON_TEXT}
            variant="outline"
            focusableWhenDisabled
            disabled={saving}
            onClick={() =>
              void save(
                () => certificatesApi.clearBinding(shown!.scope, shown!.key),
                whole ? 'Yarışmanın şablonu kaldırıldı' : `${shown!.title}: varsayılana dönüldü`,
              )
            }
          >
            Varsayılana dön
          </Button>
        ) : null}
      </div>
    </Drawer>
  );
}
