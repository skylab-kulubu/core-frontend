import type { StatusChipKind } from '@/lib/status-chip';
import { stageOf } from '@/lib/api/competition-questions';
import type { Competition, TableView } from '@/lib/api/competitions';
import { when } from '@/lib/competition-scoring';

const DEFAULT_SITE_ORIGIN = 'https://yildizskylab.com';

/** A competition's page on the club's site: its table while that is open, then its result. */
export function publicTableHref(slug: string, env = process.env.NEXT_PUBLIC_SITE_URL): string {
  const origin = (env ?? '').trim().replace(/\/+$/, '') || DEFAULT_SITE_ORIGIN;
  return `${origin}/yarisma/${encodeURIComponent(slug)}`;
}

const CHIPS: Record<TableView['state'], { kind: StatusChipKind; label: string }> = {
  hidden: { kind: 'neutral', label: 'Gizli' },
  live: { kind: 'live', label: 'Canlı' },
  frozen: { kind: 'upcoming', label: 'Donmuş' },
  ended: { kind: 'ended', label: 'Kapandı' },
  published: { kind: 'active', label: 'İlan edildi' },
};

/** Why nobody sees it: chosen so, not yet its time, or something else keeps it closed. */
function hiddenText(competition: Competition): string {
  const { status, publicResults, latestResult } = competition;
  const { visibility, freezeAt } = stageOf(competition) ?? {};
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
  return 'Etkinlik yayında değil ya da sitedeki sonuç sayfaları kapalı; tabloyu kimse görmez.';
}

/** The table outside the panel, in a word and a sentence; null for a state this panel does not know. */
export function tableStanding(
  competition: Competition,
  { state, audience, asOf }: TableView,
): { kind: StatusChipKind; label: string; text: string } | null {
  const chip = CHIPS[state];
  if (!chip) return null;
  const who = audience === 'participants' ? 'Yalnız yarışanlar' : 'Herkes';
  const freezeAt = stageOf(competition)?.freezeAt;
  const text = {
    hidden: () => hiddenText(competition),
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
