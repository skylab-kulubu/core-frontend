import { ProblemError } from '@/lib/api/core';
import type {
  NewsCapabilities,
  NewsEmail,
  NewsEmailAudience,
  NewsEmailCount,
  NewsEmailFormat,
  NewsEmailSend,
  NewsKind,
  NewsVersion,
  NewsView,
} from '@/lib/api/news';
import { mailOrigin } from '@/lib/event-mail';
import type { StatusChipKind } from '@/lib/status-chip';

/** core's limits (core `news` model.go). */
export const EMAIL_LIMITS = { subject: 150, preheader: 150, teams: 20 } as const;

/** core's News e-mails are on (NEWS_MAIL); an older core does not say: off. */
export function emailOn(news: Pick<NewsCapabilities, 'email'> | null | undefined): boolean {
  return news?.email?.enabled === true;
}

/**
 * Who chooses the audience: YK and ADMIN any Team or every member, a Leader the Teams they lead
 * and those below, a member none (their Leader does as they pass the version on).
 */
export type EmailRole = 'yk' | 'leader' | 'member';

/** The e-mail request as the editor holds it. */
export type NewsEmailForm = {
  requested: boolean;
  all: boolean;
  teamIds: string[];
  format: NewsEmailFormat;
  subject: string;
  preheader: string;
  /** The writer's statement that the mail promotes nothing. */
  notPromotional: boolean;
};

/** core's format when none is chosen: a duyuru whole, a haber's summary. */
export function defaultFormat(kind: NewsKind): NewsEmailFormat {
  return kind === 'duyuru' ? 'full' : 'summary';
}

export function emptyEmailForm(kind: NewsKind): NewsEmailForm {
  return {
    requested: false,
    all: false,
    teamIds: [],
    format: defaultFormat(kind),
    subject: '',
    preheader: '',
    notPromotional: false,
  };
}

/**
 * The request a new draft starts with, as core starts one: the version's own, YK's once it is
 * approved, none over a published version (its mail was that version's).
 */
export function emailFormFrom(version: NewsVersion | null | undefined, kind: NewsKind) {
  const empty = emptyEmailForm(kind);
  if (!version || version.state === 'live') return empty;
  const email = version.approval ? version.approvedEmail : version.email;
  if (!email?.requested) return empty;
  return {
    requested: true,
    all: email.audience?.all === true,
    teamIds: [...(email.audience?.teamIds ?? [])],
    format: email.format ?? empty.format,
    subject: email.subject ?? '',
    preheader: email.preheader ?? '',
    notPromotional: email.commercialContentAbsent === true,
  } satisfies NewsEmailForm;
}

export function noAudience(audience: NewsEmailAudience | null | undefined): boolean {
  return !audience?.all && !audience?.teamIds?.length;
}

/**
 * Whether core takes the request as it stands: it refuses one that names no audience, unless a
 * member asks. One it holds already (a member's, opened by their Leader) stays as it is.
 */
export function emailWritable(form: NewsEmailForm, role: EmailRole): boolean {
  return !form.requested || role === 'member' || !noAudience(form);
}

/**
 * The request as a draft write takes it, a merge patch inside: null for none, the Teams cleared
 * for every member.
 */
export function emailPayload(form: NewsEmailForm): NewsEmailPayload {
  if (!form.requested) return null;
  return {
    requested: true,
    audience: form.all
      ? { all: true, teamIds: null }
      : { all: false, teamIds: form.teamIds.length ? [...form.teamIds] : null },
    format: form.format,
    subject: form.subject.trim() || null,
    preheader: form.preheader.trim() || null,
    commercialContentAbsent: form.notPromotional,
  };
}

export type NewsEmailPayload =
  | (Omit<NewsEmail, 'subject' | 'preheader'> & {
      subject: string | null;
      preheader: string | null;
    })
  | null;

/** What keeps the request from being submitted, in the editor's words. */
export function emailBlockers(form: NewsEmailForm, role: EmailRole): string[] {
  if (!form.requested) return [];
  const out: string[] = [];
  if (role !== 'member' && noAudience(form)) out.push('E-postanın kime gideceğini seç.');
  if (role === 'leader' && form.all) out.push('Kayıtlı herkese yalnız YK gönderebilir; ekip seç.');
  if (!form.notPromotional) out.push('Tanıtım beyanını işaretle.');
  return out;
}

/** Whether a refused write was refused for its e-mail request alone. */
export function isEmailRefusal(error: unknown): boolean {
  return (
    error instanceof ProblemError &&
    (error.status === 409 || error.status === 422) &&
    (error.fields.field === 'email' || Boolean(error.code?.startsWith('news_email_')))
  );
}

/**
 * The request a version stands with, as core reads it: YK's decision once it is approved, else as
 * its Leader passed it on, else as it was written; null when it asks for none.
 */
export function versionEmail(version: NewsVersion | null | undefined): NewsEmail | null {
  const email = version?.approval
    ? version.approvedEmail
    : (version?.leaderEmail ?? version?.email);
  return email?.requested ? email : null;
}

/** The mail's subject as SkyNotify writes it when the request names none. */
export function emailSubject(email: NewsEmail, title: string, kind: NewsKind): string {
  return email.subject?.trim() || (kind === 'duyuru' ? `Duyuru: ${title}` : title);
}

/** One key for an audience: the same Teams in any order are one. */
export function audienceKey(audience: NewsEmailAudience | null | undefined): string {
  if (!audience) return '';
  if (audience.all) return 'all';
  return [...new Set(audience.teamIds ?? [])].sort().join(',');
}

export type TeamName = (id: string) => string | undefined;

/** "Kayıtlı herkes", "WEBLAB, AIRLAB"; a Team whose name is not known is counted, never hidden. */
export function audienceText(
  audience: NewsEmailAudience | null | undefined,
  teamName: TeamName,
): string {
  if (noAudience(audience)) return 'Seçilmedi';
  if (audience?.all) return 'Kayıtlı herkes';
  const ids = audience?.teamIds ?? [];
  const names = ids.map(teamName).filter((name): name is string => Boolean(name));
  const unknown = ids.length - names.length;
  if (unknown) names.push(names.length ? `${unknown} ekip daha` : `${unknown} ekip`);
  return names.join(', ');
}

/** Whether every Team of the audience has a name to show. */
export function audienceNamed(audience: NewsEmailAudience | null | undefined, teamName: TeamName) {
  return Boolean(audience?.all) || (audience?.teamIds ?? []).every((id) => Boolean(teamName(id)));
}

export const FORMAT_LABEL: Record<NewsEmailFormat, string> = {
  full: 'Tam metin',
  summary: 'Özet ve bağlantı',
};

/** The format as asked, and as it goes when that differs. */
export function formatText(
  format: NewsEmailFormat | undefined,
  sent?: NewsEmailFormat | null,
): string {
  if (!format) return '—';
  if (sent && sent !== format) {
    return sent === 'full' ? 'Tam metin (özet şu an gönderilemiyor)' : FORMAT_LABEL[sent];
  }
  return FORMAT_LABEL[format];
}

const NUMBER = new Intl.NumberFormat('tr-TR');
export const people = (count: number) => `${NUMBER.format(count)} kişi`;

/** How many the mail reaches, and how many of the audience it does not. */
export function countText(count: NewsEmailCount): string {
  const skipped = Object.values(count.skipped ?? {}).reduce<number>((sum, n) => sum + (n ?? 0), 0);
  return skipped
    ? `${people(count.counts.total)} (${people(skipped)} e-posta almıyor)`
    : people(count.counts.total);
}

/** Why the mail cannot go to a counted audience; null when it can. */
export function countProblem(count: NewsEmailCount): string | null {
  if (count.alreadySent) return 'Bu kitleye daha önce gönderildi ya da gönderilmek üzere.';
  if (!count.counts.total) return 'Bu kitlede e-posta alacak kimse yok.';
  return null;
}

/** Why a send failed, for the codes a person can act on. */
const SEND_FAILURE: Record<string, string> = {
  expired: '24 saat içinde gönderilemedi.',
  team_gone: 'Kitledeki ekip artık yok.',
  'news_send.no_recipients': 'Kitlede e-posta alacak kimse yoktu.',
  'news_send.not_published': 'Haber gönderim sırasında yayında değildi.',
  'news_send.template_missing': "SkyNotify'da haber şablonu yok.",
};

/** SkyNotify is still sending it, or has it waiting. */
function onItsWay(send: NewsEmailSend): boolean {
  return (
    send.state === 'sent' &&
    (!send.delivery || ['sending', 'scheduled'].includes(send.delivery.status))
  );
}

export type SendStatus = { label: string; chip: StatusChipKind; lines: string[] };

/** A send as the record's page says it: where it stands, and what is worth knowing about it. */
export function sendStatus(send: NewsEmailSend): SendStatus {
  const maybe = send.maybeSent ? ["SkyNotify'dan yanıt gelmedi; e-posta gitmiş olabilir."] : [];
  switch (send.state) {
    case 'waiting':
      return {
        label: 'Bekliyor',
        chip: 'pending',
        lines: [send.createdAt ? 'Haber sitelere yazılınca gider.' : 'Haber yayına girince gider.'],
      };
    case 'pending':
      return {
        label: 'Bekliyor',
        chip: 'pending',
        lines: [
          send.sending
            ? "SkyNotify'a veriliyor; şu an geri çekilemez."
            : send.code
              ? "SkyNotify'a verilemedi; yeniden deneniyor."
              : "SkyNotify'a veriliyor.",
        ],
      };
    case 'cancelled':
      return { label: 'İptal edildi', chip: 'cancelled', lines: maybe };
    case 'failed':
      return {
        label: 'Gönderilemedi',
        chip: 'cancelled',
        lines: [
          (send.code && SEND_FAILURE[send.code]) ||
            `SkyNotify kabul etmedi${send.code ? ` (${send.code})` : ''}.`,
          ...maybe,
        ],
      };
    default:
      return sentStatus(send);
  }
}

function sentStatus(send: NewsEmailSend): SendStatus {
  const { delivery, counts } = send;
  const lines: string[] = [];
  if (delivery) {
    lines.push(
      [
        `${NUMBER.format(delivery.sent)} kişiye gönderildi`,
        delivery.waiting ? `${NUMBER.format(delivery.waiting)} sırada` : '',
        delivery.failed ? `${NUMBER.format(delivery.failed)} başarısız` : '',
        delivery.undelivered ? `${NUMBER.format(delivery.undelivered)} ulaşmadı` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    );
  } else if (counts) {
    lines.push(people(counts.queued || counts.total));
  }
  if (counts?.alreadyReceived) lines.push(`${people(counts.alreadyReceived)} daha önce almıştı.`);
  switch (delivery?.status) {
    case 'cancelled':
      return { label: "SkyNotify'da iptal edildi", chip: 'cancelled', lines };
    case 'failed':
    case 'fire_failed':
      return { label: 'Gönderilemedi', chip: 'cancelled', lines };
    case 'sent':
      return { label: 'Gönderildi', chip: 'live', lines };
    default:
      return { label: 'Gönderiliyor', chip: 'upcoming', lines };
  }
}

/** The send's page in SkyNotify. */
export function mailTaskHref(taskId: string, origin = mailOrigin()): string {
  return `${origin.replace(/\/+$/, '')}/mail-tasks/show/${encodeURIComponent(taskId)}`;
}

/** A published version's send, not gone yet. One approved for later goes with its version. */
export function isYetToGo(send: NewsEmailSend): boolean {
  return send.state === 'pending' || (send.state === 'waiting' && Boolean(send.createdAt));
}

/**
 * Whether "E-postayı geri çek" is there: core takes it back with a narrowing of the live News.
 * Newer core says so itself (`can.withdrawEmail`).
 */
export function canWithdrawEmail(
  view: Pick<NewsView, 'can' | 'publication' | 'live' | 'emailSends'> | null | undefined,
): boolean {
  if (view?.can?.withdrawEmail !== undefined) return view.can.withdrawEmail;
  return Boolean(
    view?.can?.restrict &&
    view.publication === 'live' &&
    view.live &&
    view.emailSends?.some(isYetToGo),
  );
}

/** What taking the News off the surfaces does to its e-mails; nothing when it has none. */
export function takenOffText(sends: readonly NewsEmailSend[] | undefined): string {
  const out: string[] = [];
  if (sends?.some((send) => isYetToGo(send) && !send.sending))
    out.push('Bekleyen e-posta iptal edilir.');
  if (sends?.some((send) => onItsWay(send) || send.state === 'pending'))
    out.push("SkyNotify'a verilen e-posta durmaz.");
  return out.join(' ');
}

/** The News is off the surfaces and SkyNotify is still sending its mail. */
export function sendsOn(view: Pick<NewsView, 'publication' | 'emailSends'>): boolean {
  return view.publication !== 'live' && Boolean(view.emailSends?.some(onItsWay));
}
