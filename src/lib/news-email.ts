import { ProblemError } from '@/lib/api/core';
import type {
  NewsCapabilities,
  NewsEmail,
  NewsEmailAudience,
  NewsEmailCount,
  NewsEmailFormat,
  NewsEmailSend,
  NewsEmailYear,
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
 * Who chooses the audience: YK and ADMIN any Team, everyone registered or the year's members, a
 * Leader the Teams they lead and those below, a member none (their Leader does as they pass the
 * version on).
 */
export type EmailRole = 'yk' | 'leader' | 'member';

/** The audience as it is chosen: one of the three, or none yet. */
export type AudienceChoice = {
  /** Everyone registered. */
  all: boolean;
  teamIds: string[];
  /** The Season whose members it goes to; null for the other two. */
  yearSeasonId: string | null;
};

export const NO_AUDIENCE: AudienceChoice = { all: false, teamIds: [], yearSeasonId: null };

export function audienceChoice(audience: NewsEmailAudience | null | undefined): AudienceChoice {
  return {
    all: audience?.all === true,
    teamIds: [...(audience?.teamIds ?? [])],
    yearSeasonId: (audience?.yearMembers && audience.seasonId) || null,
  };
}

/** The choice as core names it. */
export function audienceOf(choice: AudienceChoice): NewsEmailAudience {
  if (choice.all) return { all: true };
  if (choice.yearSeasonId) return { yearMembers: true, seasonId: choice.yearSeasonId };
  return { teamIds: choice.teamIds };
}

/** The e-mail request as the editor holds it. */
export type NewsEmailForm = AudienceChoice & {
  requested: boolean;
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
    ...NO_AUDIENCE,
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
    ...audienceChoice(email.audience),
    format: email.format ?? empty.format,
    subject: email.subject ?? '',
    preheader: email.preheader ?? '',
    notPromotional: email.commercialContentAbsent === true,
  } satisfies NewsEmailForm;
}

export function noAudience(audience: NewsEmailAudience | null | undefined): boolean {
  return !audience?.all && !audience?.yearMembers && !audience?.teamIds?.length;
}

/**
 * Whether core takes the request as it stands: it refuses one that names no audience, unless a
 * member asks. One it holds already (a member's, opened by their Leader) stays as it is.
 */
export function emailWritable(form: NewsEmailForm, role: EmailRole): boolean {
  return !form.requested || role === 'member' || !noAudience(audienceOf(form));
}

/** Whether core knows the year's members as an audience: an older one takes no such field. */
export function knowsYears(news: Pick<NewsCapabilities, 'email'>): boolean {
  return news.email?.yearMembers !== undefined;
}

/**
 * The request as a draft write takes it, a merge patch inside: null for none, and the audiences
 * not chosen cleared. `years` (knowsYears): the year's fields are among them.
 */
export function emailPayload(form: NewsEmailForm, years = false): NewsEmailPayload {
  if (!form.requested) return null;
  const { all, yearSeasonId } = form;
  return {
    requested: true,
    audience: {
      all,
      teamIds: all || yearSeasonId || !form.teamIds.length ? null : [...form.teamIds],
      ...(years ? { yearMembers: yearSeasonId ? true : null, seasonId: yearSeasonId } : {}),
    },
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

/** What keeps the request from being submitted, in the editor's words; `year` is core's offer. */
export function emailBlockers(
  form: NewsEmailForm,
  role: EmailRole,
  year?: NewsEmailYear | null,
): string[] {
  if (!form.requested) return [];
  const out: string[] = [];
  if (role !== 'member' && noAudience(audienceOf(form)))
    out.push('E-postanın kime gideceğini seç.');
  if (role === 'leader' && form.all) out.push('Kayıtlı herkese yalnız YK gönderebilir; ekip seç.');
  if (role === 'leader' && form.yearSeasonId)
    out.push('Yılın üyelerine yalnız YK gönderebilir; ekip seç.');
  if (role === 'yk' && form.yearSeasonId && form.yearSeasonId !== year?.seasonId)
    out.push('E-postanın kitlesindeki yıl artık seçilemez; kitleyi yeniden seç.');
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
  if (audience.yearMembers) return `year:${audience.seasonId ?? ''}`;
  return [...new Set(audience.teamIds ?? [])].sort().join(',');
}

export type TeamName = (id: string) => string | undefined;
/** A membership year's label ("2026–2027") by its Season's id. */
export type YearLabel = (seasonId: string) => string | undefined;

/** "2026–2027 yılı üyeleri". */
export const yearMembersText = (label: string | undefined) =>
  label ? `${label} yılı üyeleri` : 'Yılın üyeleri';

/** The years' labels: core's own of the years given, else the Seasons' names. */
export function yearLabeler(
  years: readonly (NewsEmailYear | null | undefined)[],
  seasons: readonly { id: string; name: string }[] = [],
): YearLabel {
  return (id) =>
    years.find((year) => year?.seasonId === id)?.label ??
    seasons.find((season) => season.id === id)?.name;
}

/**
 * "Kayıtlı herkes", "2026–2027 yılı üyeleri", "WEBLAB, AIRLAB"; a Team whose name is not known is
 * counted, never hidden.
 */
export function audienceText(
  audience: NewsEmailAudience | null | undefined,
  teamName: TeamName,
  yearLabel?: YearLabel,
): string {
  if (noAudience(audience)) return 'Seçilmedi';
  if (audience?.all) return 'Kayıtlı herkes';
  if (audience?.yearMembers) return yearMembersText(yearLabel?.(audience.seasonId ?? ''));
  const ids = audience?.teamIds ?? [];
  const names = ids.map(teamName).filter((name): name is string => Boolean(name));
  const unknown = ids.length - names.length;
  if (unknown) names.push(names.length ? `${unknown} ekip daha` : `${unknown} ekip`);
  return names.join(', ');
}

/** Whether every Team of the audience has a name to show. */
export function audienceNamed(audience: NewsEmailAudience | null | undefined, teamName: TeamName) {
  if (audience?.all || audience?.yearMembers) return true;
  return (audience?.teamIds ?? []).every((id) => Boolean(teamName(id)));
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

/**
 * How many the mail reaches, those of them who opened no account yet told apart, and how many of
 * the audience's accounts it does not reach.
 */
export function countText(count: NewsEmailCount): string {
  const skipped = Object.entries(count.skipped ?? {}).reduce(
    (sum, [reason, n]) => (reason === 'noAccount' ? sum : sum + (n ?? 0)),
    0,
  );
  const { total, withoutAccount = 0 } = count.counts;
  const reached = withoutAccount
    ? `${people(total)}: ${NUMBER.format(total - withoutAccount)} hesabı olan, ${NUMBER.format(withoutAccount)} hesabını açmamış üye`
    : people(total);
  return skipped ? `${reached} (${people(skipped)} e-posta almıyor)` : reached;
}

/** The year's members an older core does not mail for want of an account; null when none. */
export function noAccountText(count: NewsEmailCount): string | null {
  const members = count.skipped?.noAccount;
  return members ? `${NUMBER.format(members)} üye hesabını açmadığı için almayacak.` : null;
}

/**
 * What the count does not know: core counts who had the News by an earlier e-mail of it too, and
 * SkyNotify leaves them out as it sends. Null while none has gone.
 */
export function hadItText(sends: readonly NewsEmailSend[] | undefined): string | null {
  return sends?.some((send) => send.state === 'sent' || send.maybeSent || send.sending)
    ? 'Sayıda bu haberi daha önce alanlar da olabilir; onlara yeniden gitmez.'
    : null;
}

/** Why the mail cannot go to a counted audience; null when it can. */
export function countProblem(count: NewsEmailCount): string | null {
  if (count.alreadySent) return 'Bu kitleye daha önce gönderildi ya da gönderilmek üzere.';
  if (!count.counts.total) return 'Bu kitlede e-posta alacak kimse yok.';
  return null;
}

const PASSING_FAULT = 'Geçici bir arıza yüzünden gönderilemedi; yeni sürümle yeniden iste.';

/** Why a send failed. A code that is not here is a fault of the request, not of the News. */
const SEND_FAILURE: Record<string, string> = {
  expired: '24 saat içinde gönderilemedi.',
  team_gone: 'Kitledeki ekip artık yok.',
  'news_send.year_changed': 'Kitledeki yıl gönderimden önce bitti.',
  'news_send.year_not_set':
    'Üyelik yılı bitti, yenisi açılmadı; e-posta gitmedi. Yıl açılınca haberi yeni sürümle gönder.',
  'news_send.no_recipients': 'Kitlede e-posta alacak kimse yoktu.',
  'news_send.not_published': 'Haber gönderim sırasında yayında değildi.',
  'news_send.template_missing': "SkyNotify'da haber şablonu yok.",
  'news_send.private_record': 'Haber herkese açık değil.',
  'news_send.team_unknown': 'Kitledeki ekip artık yok.',
  'schedule.content_invalid': 'E-posta bu içerikle oluşturulamadı.',
  'schedule.variables_missing': 'E-posta bu içerikle oluşturulamadı.',
  'schedule.not_scheduled': 'Zamanlanmış gönderim o sırada değişti; yeni sürümle yeniden iste.',
  // One scheduled in SkyNotify, when its time came
  fire_failed: "Saati geldiğinde gönderilemedi; nedeni SkyNotify'da.",
  sender_not_allowed: 'Zamanlayan kişinin gönderme yetkisi kalmamıştı.',
  audience_unavailable: 'Kitle artık yoktu.',
  audience_empty: 'Kitlede e-posta alacak kimse yoktu.',
  category_unknown: 'Kitledeki ekip artık yok.',
  membership_year_over: 'Kitledeki yıl gönderimden önce bitti.',
  record_archived: 'Haber o sırada yayında ya da herkese açık değildi.',
  template_unavailable: "SkyNotify'da haber şablonu yok.",
  content_invalid: 'E-posta bu içerikle oluşturulamadı.',
  content_gone: "E-postanın içeriği SkyNotify'da kalmamıştı.",
  account_erased: 'E-postadaki bir kişinin hesabı silindi.',
  restored: 'SkyNotify yedekten döndü; bekleyen gönderim durduruldu.',
  too_late: 'SkyNotify zamanında gönderemedi.',
  not_enabled: "SkyNotify'da haber gönderimi kapalıydı.",
  keycloak_unavailable: PASSING_FAULT,
  preference_unavailable: PASSING_FAULT,
  record_unavailable: PASSING_FAULT,
  internal_error: PASSING_FAULT,
};
/** The code is for whoever it is reported to. */
const requestAtFault = (code?: string) =>
  `Gönderim isteği hatalı; yöneticiye bildir.${code ? ` Kod: ${code}` : ''}`;

/** core could not learn how a `sent` one ended, and asks no more: it may have gone. */
const RESULT_UNKNOWN = 'result_unknown';

/** Paused, or cancelled once some of it had gone: nothing more of it goes by itself. */
const isStopped = (send: NewsEmailSend) =>
  send.delivery?.stopped === 'paused' || send.delivery?.stopped === 'cancelled_partway';

/** SkyNotify says `failed` from the first address that failed, though others still wait. */
const stillSending = ({ status, waiting }: NonNullable<NewsEmailSend['delivery']>) =>
  status === 'sending' || (status === 'failed' && waiting > 0);

/** SkyNotify is still sending it, or has it waiting. */
function onItsWay(send: NewsEmailSend): boolean {
  return (
    send.state === 'sent' &&
    send.code !== RESULT_UNKNOWN &&
    !isStopped(send) &&
    (!send.delivery || send.delivery.status === 'scheduled' || stillSending(send.delivery))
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
      return {
        label: 'İptal edildi',
        chip: 'cancelled',
        lines:
          send.delivery?.stopped === 'cancelled_before_time'
            ? ["Saatinden önce SkyNotify'da iptal edildi; kimseye gitmedi.", ...maybe]
            : maybe,
      };
    case 'failed':
      return {
        label: 'Gönderilemedi',
        chip: 'cancelled',
        lines: [(send.code && SEND_FAILURE[send.code]) || requestAtFault(send.code), ...maybe],
      };
    default:
      return sentStatus(send);
  }
}

/** What a cancellation partway left out, and where those people can still be mailed. */
function leftOutText(remaining: number | undefined): string {
  if (remaining === 0) return 'İptal edildiğinde sırada kimse kalmamıştı.';
  const rest = "Kalanlara SkyNotify'dan gönderilir.";
  return remaining ? `${people(remaining)}ye gitmedi. ${rest}` : rest;
}

function sentStatus(send: NewsEmailSend): SendStatus {
  const { delivery, counts } = send;
  // Before `delivery`, which still says what core read last
  if (send.code === RESULT_UNKNOWN) {
    return {
      label: 'Sonucu bilinmiyor',
      chip: 'pending',
      lines: ["Sonucu öğrenilemedi; SkyNotify'daki gönderimlere bak."],
    };
  }
  if (delivery?.status === 'scheduled') {
    return { label: 'Zamanlandı', chip: 'upcoming', lines: ['Saati gelince gidecek.'] };
  }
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
    // Nobody queued: who is left once those who had it already are out
    lines.push(people(counts.queued || Math.max(0, counts.total - counts.alreadyReceived)));
  }
  if (counts?.alreadyReceived) lines.push(`${people(counts.alreadyReceived)} daha önce almıştı.`);
  // Before `status`, which may say sending, sent or failed of a stopped one
  if (delivery?.stopped === 'paused') {
    return {
      label: 'Duraklatıldı',
      chip: 'upcoming',
      lines: [...lines, "SkyNotify'dan sürdürülür."],
    };
  }
  if (delivery?.stopped === 'cancelled_partway') {
    return {
      label: 'İptal edildi',
      chip: 'cancelled',
      lines: [...lines, leftOutText(delivery.remaining)],
    };
  }
  if (delivery && stillSending(delivery)) {
    return { label: 'Gönderiliyor', chip: 'upcoming', lines };
  }
  // It went, though some addresses failed: only one that reached nobody is not sent
  if (delivery?.status === 'failed' && delivery.sent > 0) {
    return { label: 'Gönderildi', chip: 'live', lines };
  }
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
  if (sends?.some((send) => send.state === 'sent' && send.delivery?.stopped === 'paused'))
    out.push("Duraklatılan e-posta SkyNotify'dan sürdürülürse gider.");
  return out.join(' ');
}

/** The News is off the surfaces and SkyNotify is still sending its mail. */
export function sendsOn(view: Pick<NewsView, 'publication' | 'emailSends'>): boolean {
  return view.publication !== 'live' && Boolean(view.emailSends?.some(onItsWay));
}
