'use client';

import {
  Button,
  Card,
  Checkbox,
  MultiSelect,
  Radio,
  RadioGroup,
  Section,
  cn,
} from '@skylab-kulubu/skylcn-ui';
import { ExternalLink, RotateCw, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { Select } from '@/components/chrome/Select';
import { StatusChip } from '@/components/chrome/StatusChip';
import { TextArea } from '@/components/chrome/TextArea';
import { useEmailCount, type EmailCountState } from '@/components/news/use-email-count';
import { relatedTeamOptions, type NewsTeamOption } from '@/components/news/use-news-options';
import {
  newsApi,
  type NewsCapabilities,
  type NewsEmail,
  type NewsEmailAudience,
  type NewsEmailFormat,
  type NewsEmailSend,
  type NewsEmailYear,
  type NewsKind,
  type NewsVersion,
  type NewsView,
} from '@/lib/api/news';
import {
  EMAIL_LIMITS,
  FORMAT_LABEL,
  NO_AUDIENCE,
  audienceChoice,
  audienceKey,
  audienceNamed,
  audienceOf,
  audienceText,
  countProblem,
  countText,
  emailSubject,
  formatText,
  hadItText,
  mailTaskHref,
  noAccountText,
  noAudience,
  sendStatus,
  yearLabeler,
  yearMembersText,
  type AudienceChoice,
  type EmailRole,
  type NewsEmailForm,
  type TeamName,
  type YearLabel,
} from '@/lib/news-email';
import { newsProblemMessage, teamLabel } from '@/lib/news-ui';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

const HINT = `text-subtle-foreground ${TEXT_SECONDARY}`;

const WHEN = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});

/** The Teams' names: the options', else core's own beside the audiences (`emailTeams`). */
export function teamNamer(
  teams: readonly NewsTeamOption[],
  named?: NewsView['emailTeams'],
): TeamName {
  return (id) =>
    teams.find((team) => team.id === id)?.label ?? (named?.[id] ? teamLabel(named[id]) : undefined);
}

/** The Teams a person may send to: every Team for YK, those they lead (and those below) for a Leader. */
export function emailTeams(
  news: NewsCapabilities,
  role: EmailRole,
  every: readonly NewsTeamOption[],
): NewsTeamOption[] {
  if (role === 'yk') return [...every];
  const byId = new Map<string, NewsTeamOption>();
  for (const team of [
    ...news.writableTeams.filter((own) => own.basis === 'leader'),
    ...news.reviewTeams,
  ]) {
    byId.set(team.id, { id: team.id, code: team.code, label: teamLabel(team) });
  }
  return [...byId.values()].sort((a, b) => a.label.localeCompare(b.label, 'tr'));
}

/** The Teams' names, read by the question itself: it does not follow the page once it is open. */
function useTeams(news: NewsCapabilities) {
  const [teams, setTeams] = useState<NewsTeamOption[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const caps = useRef(news);
  useEffect(() => {
    let cancelled = false;
    void relatedTeamOptions(caps.current)
      .catch(() => [] as NewsTeamOption[])
      .then((next) => {
        if (!cancelled) setTeams(next);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);
  const retry = useCallback(() => {
    setTeams(null);
    setAttempt((value) => value + 1);
  }, []);
  return { teams, retry };
}

function RetryLine({ children, onRetry }: { children: ReactNode; onRetry: () => void }) {
  return (
    <span className="text-destructive">
      {children}{' '}
      <button type="button" className="underline" onClick={onRetry}>
        Tekrar dene
      </button>
    </span>
  );
}

function CountLine({
  state,
  retry,
  sends,
}: {
  state: EmailCountState;
  retry: () => void;
  /** The News's e-mails so far. */
  sends: NewsView['emailSends'];
}) {
  if (state.status === 'idle') return null;
  if (state.status === 'loading') return <>Sayılıyor…</>;
  if (state.status === 'error') return <RetryLine onRetry={retry}>{state.message}</RetryLine>;
  const problem = countProblem(state.count);
  const noAccount = noAccountText(state.count);
  const hadIt = problem ? null : hadItText(sends);
  return (
    <>
      {countText(state.count)}
      {noAccount ? <span className="block">{noAccount}</span> : null}
      {hadIt ? <span className="block">{hadIt}</span> : null}
      {problem ? <span className="text-warning block">{problem}</span> : null}
    </>
  );
}

/**
 * Who the mail goes to: YK everyone registered, the year's members while core offers them, or
 * Teams; a Leader their own Teams. A year no longer offered leaves nothing chosen: the count
 * says why.
 */
function AudienceField({
  role,
  value,
  year,
  teams,
  named,
  onChange,
}: {
  role: 'yk' | 'leader';
  value: AudienceChoice;
  /** The year whose members may be chosen (core's `news.email.yearMembers`). */
  year: NewsEmailYear | null | undefined;
  teams: readonly NewsTeamOption[];
  named: NewsView['emailTeams'];
  onChange: (value: AudienceChoice) => void;
}) {
  const id = useId();
  const [byTeam, setByTeam] = useState(value.teamIds.length > 0);
  const chosenYear = value.yearSeasonId !== null && value.yearSeasonId === year?.seasonId;
  const byTeams = !value.yearSeasonId && (byTeam || value.teamIds.length > 0);
  const mode = value.all ? 'all' : chosenYear ? 'year' : byTeams ? 'teams' : '';
  const picks = role === 'leader' || mode === 'teams';
  const teamName = teamNamer(teams, named);
  return (
    <div className="space-y-1.5">
      <span id={id} className="text-muted-foreground block text-[13px]/5 font-medium">
        Kime
      </span>
      {role === 'yk' ? (
        <RadioGroup
          aria-labelledby={id}
          value={mode}
          onValueChange={(next: unknown) => {
            setByTeam(next === 'teams');
            onChange({
              ...NO_AUDIENCE,
              all: next === 'all',
              yearSeasonId: next === 'year' && year ? year.seasonId : null,
            });
          }}
        >
          <Radio value="all" label="Kayıtlı herkes" />
          {year ? <Radio value="year" label={yearMembersText(year.label)} /> : null}
          <Radio value="teams" label="Ekipler" />
        </RadioGroup>
      ) : null}
      {role === 'leader' && (value.all || value.yearSeasonId) ? (
        <p className={HINT}>
          {value.all ? 'Kayıtlı herkes' : 'Yılın üyeleri'} seçili; onu yalnız YK gönderebilir.
        </p>
      ) : null}
      {picks ? (
        <>
          <MultiSelect
            aria-label="E-postanın gideceği ekipler"
            items={[
              ...teams.map((team) => ({ value: team.id, label: team.label })),
              ...value.teamIds
                .filter((team) => !teams.some((known) => known.id === team))
                .map((team) => ({ value: team, label: teamName(team) ?? 'Başka ekip' })),
            ]}
            value={value.teamIds}
            placeholder="Ekip seç"
            emptyText="Ekip yok"
            onValueChange={(teamIds) =>
              onChange({ ...NO_AUDIENCE, teamIds: teamIds.slice(0, EMAIL_LIMITS.teams) })
            }
          />
          <p className={HINT}>Alt ekipler de alır.</p>
        </>
      ) : null}
    </div>
  );
}

/**
 * "Bana deneme gönder": the version as its readers would get it, to the person's own address.
 * `prepare` saves what was typed first and answers the record's id, null when it could not.
 */
export function NewsEmailTestButton({
  version,
  prepare,
}: {
  version: 'latest' | 'pending';
  prepare: () => Promise<string | null>;
}) {
  const [sending, setSending] = useState(false);
  const [answer, setAnswer] = useState<{ text: string; failed: boolean } | null>(null);
  const running = useRef(false);
  async function send() {
    if (running.current) return;
    running.current = true;
    setSending(true);
    setAnswer(null);
    try {
      const id = await prepare();
      if (!id) setAnswer({ text: 'Son değişiklik kaydedilemedi; deneme gitmedi.', failed: true });
      else {
        const { sentTo } = await newsApi.emailTest(id, version);
        setAnswer({ text: `${sentTo} adresine gönderildi.`, failed: false });
      }
    } catch (err) {
      setAnswer({ text: newsProblemMessage(err, 'Deneme gönderilemedi'), failed: true });
    } finally {
      running.current = false;
      setSending(false);
    }
  }
  return (
    <div className="space-y-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        className={BUTTON_TEXT}
        pending={sending}
        onClick={() => void send()}
      >
        Bana deneme gönder
      </Button>
      <p
        role="status"
        className={cn(
          'break-words empty:hidden',
          TEXT_SECONDARY,
          answer?.failed ? 'text-destructive' : 'text-subtle-foreground',
        )}
      >
        {answer?.text}
      </p>
    </div>
  );
}

/** The editor's "E-posta": whether the News is mailed as it goes out, to whom and how. */
export function NewsEmailFields({
  value,
  role,
  held,
  year,
  teams,
  named,
  own,
  newsId,
  sends,
  title,
  summarySends,
  error,
  prepare,
  onChange,
}: {
  value: NewsEmailForm;
  role: EmailRole;
  /** Changed, but not saved until an audience is chosen. */
  held: boolean;
  /** The year whose members the person may choose (core's `news.email.yearMembers`). */
  year: NewsEmailYear | null | undefined;
  /** The Teams the person may choose (emailTeams). */
  teams: readonly NewsTeamOption[];
  /** The names core gave of the audiences' Teams. */
  named: NewsView['emailTeams'];
  /** The audience core holds for the version. */
  own: NewsEmailAudience | null | undefined;
  /** The record, once it is saved: core counts for a record. */
  newsId: string | null;
  sends: NewsView['emailSends'];
  title: string;
  /** Whether a summary goes as one (core's `news.email.summary`). */
  summarySends: boolean;
  /** core's refusal of the request; the rest of the draft was saved. */
  error: string | null;
  prepare: () => Promise<string | null>;
  onChange: (change: Partial<NewsEmailForm>) => void;
}) {
  const id = useId();
  const audience = audienceOf(value);
  const forYk = value.all || value.yearSeasonId !== null;
  const counted = value.requested && role !== 'member' && !(role === 'leader' && forYk);
  const { state, retry } = useEmailCount(newsId, 'latest', counted ? audience : null, own, 300);
  const chosen = role === 'member' || !noAudience(audience);
  return (
    <div className="space-y-3">
      <label className="text-secondary-foreground flex items-center gap-2 text-sm">
        <Checkbox
          checked={value.requested}
          onCheckedChange={(checked) => onChange({ requested: checked === true })}
        />
        E-postayla da gönder
      </label>
      {value.requested ? (
        <>
          <p className={HINT}>Onaylanıp yayına girince bir kez gider.</p>
          {role === 'member' ? (
            <p className={HINT}>Kime gideceğini lider seçer.</p>
          ) : (
            <>
              <AudienceField
                role={role}
                value={value}
                year={year}
                teams={teams}
                named={named}
                onChange={onChange}
              />
              <p role="status" className={cn(HINT, 'empty:hidden')}>
                {!chosen ? (
                  held ? (
                    'Seçmeden e-posta isteği kaydedilmez.'
                  ) : (
                    'Kime gideceği seçilmedi.'
                  )
                ) : !newsId ? (
                  'Kişi sayısı taslak kaydedilince görünür.'
                ) : (
                  <CountLine state={state} retry={retry} sends={sends} />
                )}
              </p>
            </>
          )}
          <label htmlFor={`${id}-format`} className="block space-y-1">
            <FieldLabel>Biçim</FieldLabel>
            <Select
              id={`${id}-format`}
              value={value.format}
              onChange={(event) => onChange({ format: event.target.value as NewsEmailFormat })}
            >
              <option value="full">{FORMAT_LABEL.full}</option>
              <option value="summary">{FORMAT_LABEL.summary}</option>
            </Select>
          </label>
          {value.format === 'summary' && !summarySends ? (
            <p className={`${HINT} -mt-2`}>Özet şu an gönderilemiyor; tam metin gider.</p>
          ) : null}
          <label htmlFor={`${id}-subject`} className="block space-y-1">
            <FieldLabel>Konu</FieldLabel>
            <Field
              id={`${id}-subject`}
              value={value.subject}
              maxLength={EMAIL_LIMITS.subject}
              placeholder={title || undefined}
              onChange={(event) => onChange({ subject: event.target.value })}
            />
          </label>
          <p className={`${HINT} -mt-2`}>Boşsa başlık kullanılır.</p>
          <label htmlFor={`${id}-preheader`} className="block space-y-1">
            <FieldLabel>Ön metin</FieldLabel>
            <TextArea
              id={`${id}-preheader`}
              rows={2}
              value={value.preheader}
              maxLength={EMAIL_LIMITS.preheader}
              onChange={(event) => onChange({ preheader: event.target.value })}
            />
          </label>
          <p className={`${HINT} -mt-2`}>
            Gelen kutusunda konudan sonra görünür. Boşsa özet kullanılır.
          </p>
          <label className="text-secondary-foreground flex items-start gap-2 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={value.notPromotional}
              onCheckedChange={(checked) => onChange({ notPromotional: checked === true })}
            />
            <span>
              Postanın asıl amacı tanıtım değildir. Kısa sponsor teşekkürü ve logo serbesttir.
            </span>
          </label>
          {error ? (
            <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
              {error}
            </p>
          ) : null}
          {chosen ? <NewsEmailTestButton version="latest" prepare={prepare} /> : null}
        </>
      ) : null}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-foreground min-w-0 break-words">{children}</dd>
    </div>
  );
}

const FACTS = 'space-y-1 text-[13px]/5';
const BOX = 'border-border-subtle space-y-3 border-t pt-3';

/**
 * YK's answer to the version's e-mail request, nothing chosen beforehand. "E-postayla yayınla"
 * opens once the audience's names and its count are on screen, and not for an audience that had
 * the News already; without the mail it may always be approved.
 */
export function NewsEmailDecision({
  email,
  version,
  newsId,
  kind,
  news,
  names,
  sends,
  onChange,
}: {
  email: NewsEmail;
  version: Pick<NewsVersion, 'title'>;
  newsId: string;
  kind: NewsKind;
  news: NewsCapabilities;
  names: NewsView['emailTeams'];
  sends: NewsView['emailSends'];
  onChange: (approved: boolean) => void;
}) {
  const id = useId();
  const [choice, setChoice] = useState('');
  const { state, retry } = useEmailCount(newsId, 'pending');
  const { teams, retry: rereadTeams } = useTeams(news);
  const teamName = teamNamer(teams ?? [], names);
  const named = audienceNamed(email.audience, teamName);
  const count = state.status === 'ready' ? state.count : null;
  const yearLabel = yearLabeler([count?.year, news.email?.yearMembers]);
  const moved = Boolean(count && audienceKey(count.audience) !== audienceKey(email.audience));
  const shown = Boolean(count) && named && !moved;
  const problem = count && shown ? countProblem(count) : null;
  return (
    <div className={BOX}>
      <p id={id} className="text-foreground text-sm font-medium">
        E-posta
      </p>
      <dl className={FACTS}>
        <Fact label="Kime">
          {named ? (
            audienceText(email.audience, teamName, yearLabel)
          ) : teams ? (
            <RetryLine onRetry={rereadTeams}>Ekip adları okunamadı.</RetryLine>
          ) : (
            'Yükleniyor…'
          )}
        </Fact>
        <Fact label="Kişi">
          <span role="status">
            {moved ? (
              'Bekleyen sürüm değişti; sayfayı yenile.'
            ) : (
              <CountLine state={state} retry={retry} sends={sends} />
            )}
          </span>
        </Fact>
        <Fact label="Konu">{emailSubject(email, version.title, kind)}</Fact>
        {email.preheader ? <Fact label="Ön metin">{email.preheader}</Fact> : null}
        <Fact label="Biçim">{formatText(email.format, count?.sentFormat)}</Fact>
      </dl>
      <RadioGroup
        aria-labelledby={id}
        value={choice}
        onValueChange={(next: unknown) => {
          setChoice(String(next));
          onChange(next === 'mail');
        }}
      >
        <Radio value="mail" disabled={!shown || Boolean(problem)} label="E-postayla yayınla" />
        <Radio value="none" label="Postasız yayınla" />
      </RadioGroup>
      <NewsEmailTestButton version="pending" prepare={async () => newsId} />
    </div>
  );
}

/** What the Leader passes a member's e-mail request on with, and what still keeps it. */
export type ForwardEmail = { audience?: NewsEmailAudience; problem: string | null };

export const FORWARD_AUDIENCE_MISSING = 'E-postanın kime gideceğini seç.';
export const FORWARD_COUNT_MISSING = 'Kişi sayısı görünmeden iletilemez.';

/** The Leader's part of a member's e-mail request: who it goes to, counted before it is passed on. */
export function NewsEmailForward({
  email,
  version,
  newsId,
  kind,
  news,
  names,
  sends,
  onChange,
}: {
  email: NewsEmail;
  version: Pick<NewsVersion, 'title'>;
  newsId: string;
  kind: NewsKind;
  news: NewsCapabilities;
  names: NewsView['emailTeams'];
  sends: NewsView['emailSends'];
  onChange: (value: ForwardEmail) => void;
}) {
  const role = news.canManage || news.canApprove ? 'yk' : 'leader';
  const [choice, setChoice] = useState(() => audienceChoice(email.audience));
  const audience = useMemo(() => audienceOf(choice), [choice]);
  const { teams } = useTeams(news);
  const own = audienceKey(audience) === audienceKey(email.audience);
  const { state, retry } = useEmailCount(newsId, 'pending', audience, email.audience, 300);
  const count = state.status === 'ready' ? state.count : null;
  const problem = noAudience(audience)
    ? FORWARD_AUDIENCE_MISSING
    : count
      ? countProblem(count)
      : FORWARD_COUNT_MISSING;

  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    latest.current({
      // Left as it was, the request goes on as it is: YK may have chosen its audience
      audience: own ? undefined : audience,
      problem,
    });
  }, [own, audience, problem]);

  return (
    <div className={BOX}>
      <p className="text-foreground text-sm font-medium">E-posta</p>
      <dl className={FACTS}>
        <Fact label="Konu">{emailSubject(email, version.title, kind)}</Fact>
        {email.preheader ? <Fact label="Ön metin">{email.preheader}</Fact> : null}
        <Fact label="Biçim">{formatText(email.format, count?.sentFormat)}</Fact>
      </dl>
      <AudienceField
        role={role}
        value={choice}
        year={news.email?.yearMembers}
        teams={emailTeams(news, role, teams ?? [])}
        named={names}
        onChange={setChoice}
      />
      <p role="status" className={cn(HINT, 'empty:hidden')}>
        <CountLine state={state} retry={retry} sends={sends} />
      </p>
      <NewsEmailTestButton version="pending" prepare={async () => newsId} />
    </div>
  );
}

/** The News's e-mails: where each stands, its page in SkyNotify, and taking back one not gone. */
export function NewsEmailSends({
  sends,
  teamName,
  yearLabel,
  linked,
  stillGoing,
  onRefresh,
  onWithdraw,
}: {
  sends: readonly NewsEmailSend[];
  teamName: TeamName;
  yearLabel: YearLabel;
  /** Whether the person reads the sends in SkyNotify (YK, ADMIN, DK). */
  linked: boolean;
  /** The News is off the surfaces while SkyNotify still sends. */
  stillGoing: boolean;
  onRefresh: () => Promise<void>;
  /** Left out when there is nothing the person may take back. */
  onWithdraw?: () => void;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card className="p-4">
      <Section
        title="E-posta gönderimi"
        level={2}
        action={
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={BUTTON_TEXT}
            pending={refreshing}
            onClick={() => {
              setRefreshing(true);
              setError(null);
              void onRefresh()
                .catch((cause) => setError(newsProblemMessage(cause, 'Durum okunamadı')))
                .finally(() => setRefreshing(false));
            }}
          >
            <RotateCw aria-hidden />
            Durumu yenile
          </Button>
        }
      >
        {error ? (
          <p role="alert" className={`text-destructive pt-2 ${TEXT_SECONDARY}`}>
            {error}
          </p>
        ) : null}
        <ul className="divide-border-subtle divide-y pt-2">
          {sends.map((send, index) => {
            const status = sendStatus(send);
            const at = send.doneAt ?? send.createdAt;
            return (
              <li key={`${send.versionNumber}-${index}`} className="space-y-1 py-2">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <StatusChip kind={status.chip} label={status.label} />
                  <span className="text-foreground min-w-0 text-sm break-words">
                    {audienceText(send.audience, teamName, yearLabel)}
                  </span>
                </div>
                {status.lines.map((line) => (
                  <p key={line} className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
                    {line}
                  </p>
                ))}
                <p className={HINT}>
                  {[
                    `Sürüm ${send.versionNumber}`,
                    FORMAT_LABEL[send.sentFormat ?? send.format],
                    at ? WHEN.format(new Date(at)) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {send.taskId && linked ? (
                  <a
                    href={mailTaskHref(send.taskId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      'text-skylab-300 inline-flex items-center gap-1 underline',
                      TEXT_SECONDARY,
                    )}
                  >
                    SkyNotify&apos;da aç
                    <ExternalLink aria-hidden className="size-3" />
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
        {stillGoing ? (
          <p className={`text-warning ${TEXT_SECONDARY}`}>
            Haber yayında değil ama SkyNotify&apos;a verilen e-posta durmaz.
          </p>
        ) : null}
        {onWithdraw ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={cn(BUTTON_TEXT, 'mt-1')}
            onClick={onWithdraw}
          >
            <Undo2 aria-hidden />
            E-postayı geri çek
          </Button>
        ) : null}
      </Section>
    </Card>
  );
}
