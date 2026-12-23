import type {
  AccessReview,
  ReviewCounts,
  ReviewDecision,
  ReviewItem,
  ReviewItemFilter,
  ReviewOutcome,
  ReviewScope,
  ReviewStatus,
  ReviewTarget,
} from '@/lib/api/access-reviews';
import { ProblemError } from '@/lib/api/core';
import type { CapabilitiesState } from '@/lib/capabilities-context';
import { coreProblemMessage } from '@/lib/core-problems';
import { endLabel, istanbulDay } from '@/lib/management-terms';
import { roleName } from '@/lib/role-labels';
import type { StatusChipKind } from '@/lib/status-chip';
import { daysLeft, formatDay } from '@/lib/subject-requests';

/** Where the reviews are answered; core's mails open it. */
export const ACCESS_REVIEWS_HREF = '/access-reviews';

export const SCOPE_LABELS: Record<ReviewScope, string> = {
  team_member: 'Ekip üyeliği',
  role_group: 'Yetki paketi',
  app_assignment: 'Uygulama rolü',
  admin: 'ADMIN üyeliği',
};

export const REVIEW_SCOPES = Object.keys(SCOPE_LABELS) as ReviewScope[];

const STATUS: Record<ReviewStatus, { label: string; kind: StatusChipKind }> = {
  opening: { label: 'Hazırlanıyor', kind: 'upcoming' },
  open: { label: 'Açık', kind: 'active' },
  closing: { label: 'Kapanıyor', kind: 'pending' },
  closed: { label: 'Kapandı', kind: 'ended' },
};

export function reviewStatus(status: ReviewStatus): { label: string; kind: StatusChipKind } {
  return STATUS[status] ?? { label: status, kind: 'neutral' };
}

/** How many items wait for the reader; `undefined` when no open review is theirs to answer. */
export function pendingReviewCount(state: CapabilitiesState): number | undefined {
  return state.status === 'ready' ? state.data.accessReview?.pendingItems : undefined;
}

/**
 * Whether the menu shows the reviews: an open one is the reader's to answer, or core's reviews
 * are on and they read every Group (YK starts one, DK reads the results).
 */
export function showsAccessReviews(state: CapabilitiesState): boolean {
  if (state.status !== 'ready') return false;
  return (
    Boolean(state.data.accessReview) ||
    (state.data.features?.accessReviews === true && state.data.can?.['group.read'] === true)
  );
}

/** Whether core answered that its reviews are off. */
export function accessReviewsOff(error: unknown): boolean {
  return error instanceof ProblemError && error.status === 404;
}

/** "31.05.2027 – 30.06.2027" */
export function reviewPeriod({ opensAt, closesAt }: Pick<AccessReview, 'opensAt' | 'closesAt'>) {
  return `${endLabel(opensAt)} – ${endLabel(closesAt)}`;
}

/** "12 gün"; on its last day "Son gün". */
export function reviewTimeLeft(closesAt: string, today: string): string {
  const left = daysLeft(istanbulDay(closesAt), today);
  return left > 0 ? `${left} gün` : 'Son gün';
}

/** What names a target in the address and tells its items apart. */
export function targetKey({ groupId, clientId }: Pick<ReviewTarget, 'groupId' | 'clientId'>) {
  return groupId ?? clientId ?? '';
}

/** "WEBLAB", "WEBLAB › FRONTEND", a package's or an app's name. */
export function targetName(
  target: Pick<ReviewTarget, 'groupPath' | 'clientId' | 'appName'>,
): string {
  if (!target.groupPath) return target.appName || target.clientId || '';
  const parts = target.groupPath.split('/').filter(Boolean);
  const from = parts[0] === 'UYELER' && parts.length > 2 ? 2 : 1;
  return (parts.length > from ? parts.slice(from) : parts).join(' › ');
}

/** The filter that reads a target's items; an app's are told apart by `targetKey` after it. */
export function targetFilter(target: ReviewTarget): ReviewItemFilter {
  return target.groupId ? { groupId: target.groupId } : { scope: target.scope };
}

/** The ones waiting for the reader first, each part in core's order. */
export function sortTargets(targets: readonly ReviewTarget[]): ReviewTarget[] {
  return [...targets].sort((a, b) => Number(Boolean(b.pending)) - Number(Boolean(a.pending)));
}

/**
 * Remove answers that took nobody out, for whatever reason. While core is `applying` them, the
 * ones it has not come to are not among them.
 */
export function notCarriedOut({ remove, skipped, failed }: ReviewCounts, applying = false): number {
  return (applying ? 0 : remove) + skipped + failed;
}

/** The answered ones of those still there or taken out by the review: "12/20". */
export function reviewProgress(counts: ReviewCounts): string {
  const answered = counts.keep + counts.removed + notCarriedOut(counts);
  return `${answered}/${answered + counts.undecided}`;
}

/** The person, or the masked address for an account without a name. */
export function reviewedName({
  firstName,
  lastName,
  email,
}: Pick<ReviewItem, 'firstName' | 'lastName' | 'email'>): string {
  return `${firstName} ${lastName}`.trim() || email || 'Silinmiş hesap';
}

/** A person may have several roles of an app, so its rows are named with the role. */
export function itemName(item: ReviewItem): string {
  return item.role
    ? `${reviewedName(item)}, ${roleName(item.role, item.clientId)}`
    : reviewedName(item);
}

export const DECISION_LABELS: Record<ReviewDecision, string> = {
  keep: 'Kalsın',
  remove: 'Çıksın',
};

const OUTCOME_TEXT: Partial<Record<ReviewOutcome, string>> = {
  skipped_reviewer_lost_right: 'Karar verenin yetkisi kalmadı.',
  skipped_now_management: 'Kişi bu arada yönetim görevi aldı.',
  skipped_added_again: 'Kişi karardan sonra yeniden eklendi.',
  skipped_last_admin: 'ADMIN’de oturum açabilen kimse kalmazdı.',
  failed: 'Keycloak çıkarmayı yapmadı.',
};

/** Why a remove answer took nobody out; undefined when it did, or was not carried out yet. */
export function outcomeText(outcome: ReviewOutcome | null): string | undefined {
  return outcome ? OUTCOME_TEXT[outcome] : undefined;
}

const names = new Intl.Collator('tr');

export function sortItems(items: readonly ReviewItem[]): ReviewItem[] {
  return [...items].sort((a, b) => names.compare(itemName(a), itemName(b)));
}

/** The Teams, packages and apps of `items` by name: "WEBLAB, SkyMail ve 2 yer daha". */
export function targetNames(items: readonly ReviewItem[]): string {
  const all = [...new Set(items.map(targetName))];
  const rest = all.length - 3;
  return rest > 0 ? `${all.slice(0, 3).join(', ')} ve ${rest} yer daha` : all.join(', ');
}

/** The decision column's words where the reader has no buttons, and the line under them. */
export function itemState(item: ReviewItem, closed = false): { text: string; note?: string } {
  const app = item.scope === 'app_assignment';
  if (item.gone) {
    if (item.outcome === 'removed') return { text: 'Çıkarıldı' };
    return { text: app ? 'Rol kalkmış' : 'Üyelik bitmiş' };
  }
  if (item.self) {
    return {
      text: app ? 'Kendi rolün' : 'Kendi üyeliğin',
      note: closed ? undefined : 'Karar sonra belli olur',
    };
  }
  if (!item.decision) return { text: 'Yanıtsız' };
  return { text: DECISION_LABELS[item.decision], note: decidedLine(item) };
}

/** "Ada Yılmaz, 23.12.2026" */
export function decidedLine({
  decidedBy,
  decidedAt,
}: Pick<ReviewItem, 'decidedBy' | 'decidedAt'>): string | undefined {
  if (!decidedAt) return undefined;
  return `${decidedBy?.name || 'Silinmiş hesap'}, ${formatDay(istanbulDay(decidedAt))}`;
}

/** A manual review: 3–60 days with both counted, starting today or within 30 days. */
export const REVIEW_DAYS = { min: 3, max: 60, ahead: 30 };

export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

/** Why core would refuse these days, or null. */
export function reviewDaysProblem(opensAt: string, closesAt: string, today: string): string | null {
  if (!opensAt || !closesAt) return 'Başlangıç ve son günü seç.';
  const ahead = daysLeft(opensAt, today);
  if (ahead < 0 || ahead > REVIEW_DAYS.ahead) {
    return `Başlangıç bugünden en çok ${REVIEW_DAYS.ahead} gün sonra olabilir.`;
  }
  const days = daysLeft(closesAt, opensAt) + 1;
  if (days < REVIEW_DAYS.min || days > REVIEW_DAYS.max) {
    return `Dönem ${REVIEW_DAYS.min}–${REVIEW_DAYS.max} gün sürer.`;
  }
  return null;
}

/** Why a review request failed, in Turkish. */
export function reviewProblem(error: unknown, fallback: string): string {
  return coreProblemMessage(error, fallback, { 404: 'Gözden geçirme bulunamadı; sayfayı yenile.' });
}

/** The items a refused decision request names as not the caller's to answer. */
export function refusedItems(error: unknown): string[] {
  if (!(error instanceof ProblemError) || error.status !== 403) return [];
  const items = error.fields.items;
  return Array.isArray(items)
    ? items.flatMap((item: { itemId?: unknown }) =>
        typeof item?.itemId === 'string' ? [item.itemId] : [],
      )
    : [];
}
