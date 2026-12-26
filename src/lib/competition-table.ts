import type { StatusChipKind } from '@/lib/status-chip';
import { stageOf, type Stage } from '@/lib/api/competition-questions';
import type { Competition, TableView } from '@/lib/api/competitions';
import { when } from '@/lib/competition-scoring';

const DEFAULT_SITE_ORIGIN = 'https://yildizskylab.com';

const siteOrigin = (env = '') => env.trim().replace(/\/+$/, '') || DEFAULT_SITE_ORIGIN;

/** A competition's page on the club's site: its table while that is open, then its result. */
export const publicTableHref = (slug: string, env = process.env.NEXT_PUBLIC_SITE_URL) =>
  `${siteOrigin(env)}/yarisma/${encodeURIComponent(slug)}`;

/** A Series' page there: its table by period, as it opens, of the current one. */
export const publicSeriesHref = (slug: string, env = process.env.NEXT_PUBLIC_SITE_URL) =>
  `${siteOrigin(env)}/seri/${encodeURIComponent(slug)}`;

const CHIPS: Record<TableView['state'], { kind: StatusChipKind; label: string }> = {
  hidden: { kind: 'neutral', label: 'Gizli' },
  live: { kind: 'live', label: 'Canlı' },
  frozen: { kind: 'upcoming', label: 'Donmuş' },
  ended: { kind: 'ended', label: 'Kapandı' },
  published: { kind: 'active', label: 'İlan edildi' },
};

/** The Stage the table outside is of: core says which where there are several. */
export const outsideStage = (competition: Competition, view?: TableView): Stage | null =>
  competition.stages.find((stage) => stage.id === view?.stageId) ?? stageOf(competition);

/**
 * What core works the table outside out from (docs/competitions.md "Who sees the table"), beside
 * the Event and the time; null for a core that shows none.
 */
export function tableRuleOf(competition: Competition): string | null {
  const stage = stageOf(competition);
  if (!stage?.visibility) return null;
  const { status, publicResults, latestResult } = competition;
  const tables = competition.stages.flatMap(({ visibility, freezeAt }) => [visibility, freezeAt]);
  return JSON.stringify([status, publicResults, latestResult?.version, ...tables]);
}

/** Why nobody sees it: chosen so, not yet its time, or something else keeps it closed. */
function hiddenText(competition: Competition, stage: Stage | null): string {
  const { status, publicResults, latestResult } = competition;
  const { visibility, freezeAt } = stage ?? {};
  if (status === 'cancelled') return 'Yarışma iptal edildi; tabloyu kimse görmez.';
  if (visibility === 'hidden' && !latestResult) return 'Yalnız düzenleyenler görür.';
  if (publicResults === false && visibility !== 'participants')
    return '"Herkese açık" kapalı; tabloyu kimse görmez.';
  if (status === 'draft' || status === 'open') {
    if (visibility === 'participants') return 'Yarışma başlayınca yarışanlar görür.';
    const freeze = freezeAt ? ` ${when(freezeAt)} anında donar.` : '';
    return `Yarışma başlayınca herkes görür.${freeze}`;
  }
  // core does not say which: neither is the Competition's own
  if (status === 'closed' && !latestResult)
    // One closed before core kept the moment of it has no last table
    return 'Tabloyu kimse görmez: etkinlik yayında değil, sitedeki sonuç sayfaları kapalı ya da kapanış saati kayıtlı değil.';
  return 'Etkinlik yayında değil ya da sitedeki sonuç sayfaları kapalı; tabloyu kimse görmez.';
}

/** The table outside the panel, in a word and a sentence; null for a state this panel does not know. */
export function tableStanding(
  competition: Competition,
  view: TableView,
): { kind: StatusChipKind; label: string; text: string } | null {
  const { state, audience, asOf } = view;
  const chip = CHIPS[state];
  if (!chip) return null;
  const stage = outsideStage(competition, view);
  const who = audience === 'participants' ? 'Yalnız yarışanlar' : 'Herkes';
  const freezeAt = stage?.freezeAt;
  const text = {
    hidden: () => hiddenText(competition, stage),
    live: () => `${who} görüyor.${freezeAt ? ` ${when(freezeAt)} anında donar.` : ''}`,
    frozen: () => `${who} ${asOf ? when(asOf) : 'donma'} anındaki hâlini görüyor.`,
    ended: () =>
      `${who} ${asOf ? when(asOf) : 'kapanış'} anındaki hâlini görüyor; sonuç ilan edilmedi.`,
    published: () =>
      audience === 'nobody'
        ? '"Herkese açık" kapalı; ilanı kimse görmez.'
        : `${who} son ilan edilen sonucu görüyor.`,
  }[state]();
  return { ...chip, text };
}
