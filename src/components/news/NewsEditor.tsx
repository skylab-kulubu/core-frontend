'use client';

import {
  Button,
  Card,
  Checkbox,
  MultiSelect,
  Notice,
  SaveStatus,
  Section,
  type SaveState,
} from '@skylab-kulubu/skylcn-ui';
import {
  Archive,
  ArchiveRestore,
  ArchiveX,
  Check,
  CornerUpLeft,
  Eye,
  GitCompare,
  ImageDown,
  ImageOff,
  ListFilter,
  PenLine,
  RotateCw,
  Send,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { Select } from '@/components/chrome/Select';
import { StatusChip } from '@/components/chrome/StatusChip';
import { TextArea } from '@/components/chrome/TextArea';
import { DatePicker } from '@/components/forms/DatePicker';
import {
  NewsAttachmentsField,
  NewsCoverField,
  NewsGalleryField,
  uploadBodyImage,
  useMediaInfo,
} from '@/components/news/NewsMediaFields';
import { NewsDiff } from '@/components/news/NewsDiff';
import {
  NewsEmailDecision,
  NewsEmailFields,
  NewsEmailForward,
  NewsEmailSends,
  FORWARD_COUNT_MISSING,
  emailTeams,
  teamNamer,
  type ForwardEmail,
} from '@/components/news/NewsEmail';
import { NewsFeaturedCount } from '@/components/news/NewsFeaturedCount';
import { NewsInstagramDrawer } from '@/components/news/NewsInstagram';
import { NewsLinksField } from '@/components/news/NewsLinksField';
import { NoteField } from '@/components/news/NewsNoteField';
import { NewsPreview, type NewsPreviewData } from '@/components/news/NewsPreview';
import { NewsRemoveImageFields } from '@/components/news/NewsRemoveImageFields';
import { FlashNotice, type Flash } from '@/components/news/FlashNotice';
import { NewsSiteRequests } from '@/components/news/NewsSiteRequests';
import { RichTextEditor } from '@/components/news/RichTextEditor';
import { useNewsOptions } from '@/components/news/use-news-options';
import { useSurfaceRegister } from '@/components/news/use-surface-register';
import {
  newsApi,
  type NewsCapabilities,
  type NewsKind,
  type NewsSiteRequest,
  type NewsSurfaceOutcome,
  type NewsSurfaceRequest,
  type NewsVersion,
  type NewsView,
  type NewsWarning,
} from '@/lib/api/news';
import { ProblemError } from '@/lib/api/core';
import { toDatetimeLocal, toRfc3339 } from '@/lib/datetime-local';
import {
  NO_AUDIENCE,
  audienceText,
  canWithdrawEmail,
  emailBlockers,
  emailFormFrom,
  emailOn,
  emailPayload,
  formatText,
  isEmailRefusal,
  emailWritable,
  isYetToGo,
  knowsYears,
  versionEmail,
  sendsOn,
  takenOffText,
  yearLabeler,
  type EmailRole,
  type NewsEmailForm,
} from '@/lib/news-email';
import {
  NEWS_LIMITS,
  approvalBody,
  approvalTermsOf,
  bodyToHtml,
  createBody,
  formFromVersion,
  galleryWithoutAlt,
  newsMergePatch,
  parseTags,
  payloadFromForm,
  submitBlockers,
  isFeaturedNow,
  restrictBody,
  restrictTermsOf,
  type ApprovalTerms,
  type NewsForm,
  type NewsPayload,
  type RestrictTerms,
} from '@/lib/news-form';
import {
  KIND_LABEL,
  NEWS_STATUS,
  asksSite,
  droppedSitesText,
  isStaleNews,
  newsProblemMessage,
  NONE_ACCEPTED_TEXT,
  noneAccepted,
  outcomeText,
  personName,
  removableImages,
  saidOutcomes,
  surfaceNamer,
  surfaceOptions,
  teamLabel,
  viewStatuses,
} from '@/lib/news-ui';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useUnsavedChanges } from '@/lib/ui/use-unsaved-changes';

/** How long typing rests before the draft is saved. */
export const AUTOSAVE_DELAY_MS = 1500;

const DAY = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});

function when(raw?: string | null): string {
  if (!raw) return '';
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? '' : DAY.format(at);
}

/** A time as the date fields hold it, and back as core keeps it (to the minute). */
const sameAsField = (iso: string | null | undefined) => toRfc3339(toDatetimeLocal(iso)) ?? null;

/** The version the editor opens: the draft, else the one waiting, else the live one. */
function shownVersion(view: NewsView | null): NewsVersion | null {
  return view ? (view.draft ?? view.pending ?? view.live) : null;
}

/** The editor's fields: the News's and its e-mail request. */
type EditorForm = NewsForm & { email: NewsEmailForm };

function initialForm(view: NewsView | null, kind: NewsKind): EditorForm {
  const version = shownVersion(view);
  const form = formFromVersion(version);
  return { ...form, body: bodyToHtml(form.body), email: emailFormFrom(version, kind) };
}

/** What is saved without the e-mail request: core refused that one, or it is not whole yet. */
function withoutEmail(payload: NewsPayload): NewsPayload {
  const rest = { ...payload };
  delete rest.email;
  return rest;
}

/** Every Media id the form names, for their addresses and names. */
function mediaIds(form: NewsForm): string[] {
  return [
    ...(form.cover ? [form.cover.mediaId] : []),
    ...form.gallery.map((row) => row.mediaId),
    ...form.attachments.map((row) => row.mediaId),
    ...form.bodyImages.map((row) => row.id),
  ];
}

/** Whether the person submitted or wrote the version: their approval is their own (core's selfApproved). */
function isOwn(version: NewsVersion, userId: string | undefined): boolean {
  return Boolean(userId) && (version.submittedBy === userId || version.createdBy === userId);
}

/** A refusal for a decision without the note it needs. */
const NOTE_MISSING = new Error('note');
/** An approval that would leave the record on no surface. */
const SURFACE_MISSING = new Error('surface');
/** An approval no site of which accepted: core would refuse it. */
const NONE_ACCEPTED = new Error('none accepted');
const VERSION_MOVED = 'Bekleyen sürüm değişti. Güncel hâli yüklendi.';
/** An action held back: what was typed could not be saved first. */
const UNSAVED = new Error('unsaved');
/** A narrowing that changes nothing. */
const NOTHING_TO_RESTRICT = new Error('nothing');
/** "Görseli kaldır" without an image chosen. */
const IMAGE_MISSING = new Error('image');
/** An approval that does not answer the version's e-mail request. */
const EMAIL_UNDECIDED = new Error('email');
/** A version passed on before its e-mail has an audience, counted; the reason is its message. */
class EmailNotReady extends Error {}
/** A submission whose e-mail request core did not take. */
const EMAIL_REFUSED = new Error('email refused');

/** core's answers that mean the record is not where the page saw it: open it anew. */
const MOVED_ON = new Set([
  'news_not_published',
  'news_archived',
  'news_not_archived',
  'news_trashed',
  'news_media_not_found',
  'news_media_removed',
]);

function movedOn(err: unknown): boolean {
  return isStaleNews(err) || (err instanceof ProblemError && MOVED_ON.has(err.code ?? ''));
}
const UNSAVED_TEXT = 'Son değişiklik kaydedilemedi; düzeltip yeniden dene.';

/**
 * What a submission did, as core answered it: a change of the live record that only narrows it
 * went live at once (the restrictive change); anything else waits for the Leaders or YK.
 */
export function submitted(answer: NewsView, before: NewsView | null): string {
  if (!answer.pending && answer.live && answer.live.id !== before?.live?.id) return 'Yayına girdi';
  return answer.pending?.state === 'leader_review' ? 'Lidere sunuldu' : 'Onaya sunuldu';
}

/** What the approval would do with each site, as core said it last. */
type SitesNow = { outcomes: NewsSurfaceOutcome[]; requests: NewsSurfaceRequest[] };
type ApprovalSites = {
  /** Whether core knows of the Teams' sites at all: an older one is not asked again. */
  known: boolean;
  now: SitesNow;
  /**
   * Asks core again and shows it in the question; a failed read leaves what was there. Whether
   * another version waits now, or none: the question is about the one before.
   */
  read: () => Promise<boolean>;
  shown: (now: SitesNow) => void;
};

function sitesOf(version: NewsVersion): SitesNow {
  return { outcomes: saidOutcomes(version), requests: version.surfaceRequests ?? [] };
}

/**
 * YK's terms in the approval: the surfaces asked for (narrowed, never widened), the time and the
 * featuring; what changed goes with the approval, what did not stays as written. A Team's site
 * says what core would do with it, read again as the question opens.
 */
function ApprovalFields({
  asked,
  sites,
  surfaceName,
  featuring,
  newsId,
  onChange,
}: {
  asked: ApprovalTerms;
  sites: ApprovalSites;
  surfaceName: (key: string) => string;
  featuring: boolean;
  /** The record decided: its own featuring is not counted against the limit. */
  newsId: string;
  onChange: (terms: ApprovalTerms) => void;
}) {
  const ids = useId();
  const [terms, setTerms] = useState<ApprovalTerms>(asked);
  const [{ outcomes, requests }, setSites] = useState(sites.now);
  useEffect(() => {
    sites.shown = setSites;
    if (sites.known) void sites.read();
    return () => {
      sites.shown = () => undefined;
    };
  }, [sites]);
  const standings = new Map(
    outcomes.map((row) => [
      row.surface,
      {
        leaves: row.drops,
        text: outcomeText(
          row,
          requests.find((request) => request.surface === row.surface),
        ),
      },
    ]),
  );
  const noneLeft = noneAccepted(terms.surfaces, outcomes);
  const set = (change: Partial<ApprovalTerms>) => {
    const next = { ...terms, ...change };
    setTerms(next);
    onChange(next);
  };
  const publishAt = toRfc3339(terms.publishAt);
  const at = publishAt ? new Date(publishAt) : null;
  const nameOf = surfaceName;
  return (
    <div className="space-y-3">
      <fieldset className="space-y-1.5">
        <legend className="text-muted-foreground mb-1 text-[13px]/5 font-medium">Yayın yeri</legend>
        {asked.surfaces.map((key) => {
          const standing = standings.get(key);
          const text = standing?.text;
          return (
            <div key={key}>
              <label className="text-secondary-foreground flex items-center gap-2 text-sm">
                <Checkbox
                  checked={terms.surfaces.includes(key)}
                  aria-describedby={text ? `${ids}-${key}` : undefined}
                  onCheckedChange={(checked) =>
                    set({
                      surfaces: checked
                        ? asked.surfaces.filter((k) => k === key || terms.surfaces.includes(k))
                        : terms.surfaces.filter((k) => k !== key),
                    })
                  }
                />
                {nameOf(key)}
              </label>
              {text ? (
                <p
                  id={`${ids}-${key}`}
                  className={`pl-6 break-words ${standing?.leaves ? 'text-warning' : 'text-subtle-foreground'} ${TEXT_SECONDARY}`}
                >
                  {text}
                </p>
              ) : null}
            </div>
          );
        })}
        {noneLeft ? (
          <p className={`text-warning ${TEXT_SECONDARY}`}>
            Seçili yerlerin hiçbirinde yayımlanmaz; bu hâliyle onaylanamaz.
          </p>
        ) : null}
      </fieldset>
      <DatePicker
        label="Yayın zamanı"
        value={terms.publishAt}
        onChange={(publishAt) => set({ publishAt })}
      />
      <p className={`text-subtle-foreground -mt-2 ${TEXT_SECONDARY}`}>
        {at && at > new Date()
          ? `${when(at.toISOString())} tarihinde yayımlanır.`
          : 'Onaylanınca hemen yayımlanır.'}
      </p>
      {featuring ? (
        <>
          <DatePicker
            label="Öne çıkarma bitişi"
            value={terms.featuredUntil}
            onChange={(featuredUntil) => set({ featuredUntil })}
          />
          <p className={`text-subtle-foreground -mt-2 ${TEXT_SECONDARY}`}>
            Boşsa öne çıkmaz. En çok 30 gün.
          </p>
          <NewsFeaturedCount newsId={newsId} />
        </>
      ) : null}
    </div>
  );
}

/**
 * A narrowing of the live News (spec §7.3): the surfaces it stays on (only fewer), an earlier
 * end, the featuring ended. It goes out at once, without YK; anything more is a new version.
 */
function RestrictFields({
  current,
  surfaceName,
  featured,
  onChange,
}: {
  current: RestrictTerms;
  surfaceName: (key: string) => string;
  featured: boolean;
  onChange: (terms: RestrictTerms) => void;
}) {
  const [terms, setTerms] = useState<RestrictTerms>(current);
  const set = (change: Partial<RestrictTerms>) => {
    const next = { ...terms, ...change };
    setTerms(next);
    onChange(next);
  };
  const nameOf = surfaceName;
  return (
    <div className="space-y-3">
      <fieldset className="space-y-1.5">
        <legend className="text-muted-foreground mb-1 text-[13px]/5 font-medium">
          Kalacağı yayın yerleri
        </legend>
        {current.surfaces.map((key) => (
          <label key={key} className="text-secondary-foreground flex items-center gap-2 text-sm">
            <Checkbox
              checked={terms.surfaces.includes(key)}
              onCheckedChange={(checked) =>
                set({
                  surfaces: checked
                    ? current.surfaces.filter((k) => k === key || terms.surfaces.includes(k))
                    : terms.surfaces.filter((k) => k !== key),
                })
              }
            />
            {nameOf(key)}
          </label>
        ))}
      </fieldset>
      <DatePicker
        label="Bitiş"
        value={terms.expiresAt}
        onChange={(expiresAt) => set({ expiresAt })}
      />
      <p className={`text-subtle-foreground -mt-2 ${TEXT_SECONDARY}`}>
        Yalnız öne çekilebilir; bitişte kayıt sitelerden kalkar.
      </p>
      {featured ? (
        <label className="text-secondary-foreground flex items-center gap-2 text-sm">
          <Checkbox
            checked={terms.endFeatured}
            onCheckedChange={(checked) => set({ endFeatured: checked === true })}
          />
          Öne çıkarmayı bitir
        </label>
      ) : null}
    </div>
  );
}

function SideSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="p-4">
      <Section title={title} level={2}>
        <div className="space-y-3 pt-3">{children}</div>
      </Section>
    </Card>
  );
}

function Labelled({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <FieldLabel>{label}</FieldLabel>
      {children}
      {hint ? <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>{hint}</p> : null}
    </div>
  );
}

/** A field with its name above it and how much of its room is used beside the name. */
function Counted({
  label,
  id,
  value,
  max,
  children,
}: {
  label: string;
  id: string;
  value: string;
  max: number;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id}>
          <FieldLabel>{label}</FieldLabel>
        </label>
        <span aria-hidden className={`text-subtle-foreground tabular-nums ${TEXT_SECONDARY}`}>
          {value.length}/{max}
        </span>
      </div>
      {children}
    </div>
  );
}

/**
 * A haber's or a duyuru's editor, written into core's draft (docs/news-workflow.md): the
 * title, the summary and the body with its pictures in the middle; where it goes out, the
 * cover, what it links to and its search texts on the right; the save state and the way to
 * send it on in a bar that stays at the bottom. What is typed is saved as the draft a moment
 * later (PATCH with If-Match; the first save creates the record); a draft reaches no site
 * before YK approves it. Whoever decides sees the version waiting and decides it here.
 */
export function NewsEditor({
  kind,
  view,
  news,
  userId,
  flash,
  onCreated,
  onChanged,
  onReload,
  onRefreshSends,
  onSiteAnswer,
  onRefreshSites,
  onFlash,
}: {
  kind: NewsKind;
  /** The record as core answered it; null for a new one. */
  view: NewsView | null;
  news: NewsCapabilities;
  userId?: string;
  /** A line from the previous round, such as a decision that came too late. */
  flash?: Flash | null;
  onCreated: (view: NewsView) => void;
  onChanged: (view: NewsView) => void;
  /** Reads the record again and opens the editor anew, with a line to show. */
  onReload: (flash?: string) => void;
  /** Reads where the News's e-mails stand, and nothing else: what is being typed stays. */
  onRefreshSends: () => Promise<void>;
  /** Shows a site's answer just given. */
  onSiteAnswer: (answer: NewsSiteRequest) => void;
  /**
   * Reads what the sites answered, and nothing else: what is being typed stays. `moved`: another
   * version waits, or none; `take` shows that one's sites as well, or opens the editor anew where
   * `reopen` says the record just read holds all that is typed.
   */
  onRefreshSites: (options?: {
    take?: boolean;
    reopen?: (read: NewsView) => boolean;
  }) => Promise<{ moved: boolean; pending: NewsVersion | null } | null>;
  onFlash: (flash: string | null) => void;
}) {
  const notify = useNotify();
  const ids = useId();
  const [confirm, confirmDialog] = useConfirm();
  const [form, setForm] = useState<EditorForm>(() => initialForm(view, kind));
  const [tagsText, setTagsText] = useState(form.tags.join(', '));
  // A new record is the club's for YK and ADMIN (news:manage), else the first Team written for
  const [ownerTeamId, setOwnerTeamId] = useState<string>(() =>
    view ? (view.ownerTeamId ?? '') : news.canManage ? '' : (news.writableTeams[0]?.id ?? ''),
  );
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<NewsWarning[]>([]);
  const [stopped, setStopped] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [instagram, setInstagram] = useState(false);
  const [preview, setPreview] = useState<{
    which: 'latest' | 'pending';
    data: NewsPreviewData | null;
    error?: string;
  } | null>(null);
  const featured = news.canApprove;
  const options = useNewsOptions(news);
  const register = useSurfaceRegister();
  const surfaceName = useMemo(
    () => surfaceNamer(news.surfaces, news.requestableSurfaces, news.sites, register),
    [news.surfaces, news.requestableSurfaces, news.sites, register],
  );
  // "Görseli kaldır" (YK, ADMIN): every image the record's versions name
  const removable = useMemo(() => (view?.can?.removeMedia ? removableImages(view) : []), [view]);
  const { info, add } = useMediaInfo([...mediaIds(form), ...removable.map((image) => image.id)]);

  const idRef = useRef<string | null>(view?.id ?? null);
  const revisionRef = useRef<number>(view?.revision ?? 0);
  const formRef = useRef(form);
  formRef.current = form;
  const ownerRef = useRef(ownerTeamId);
  ownerRef.current = ownerTeamId;
  const ownerBasis = news.writableTeams.find(
    (team) => team.id === (view?.ownerTeamId ?? ownerTeamId),
  )?.basis;
  const toLeader = ownerBasis === 'member' && !news.canManage;
  const mails = emailOn(news);
  const years = knowsYears(news);
  const emailRole: EmailRole =
    news.canManage || news.canApprove ? 'yk' : ownerBasis === 'member' ? 'member' : 'leader';
  const payloadOf = useCallback(
    (from: EditorForm): NewsPayload => {
      const base = payloadFromForm(from, { featured });
      // One without an audience is not written: what core holds stays until one is chosen
      if (!mails || !emailWritable(from.email, emailRole)) return base;
      return { ...base, email: emailPayload(from.email, years) };
    },
    [featured, mails, emailRole, years],
  );
  // As core holds it, a member's e-mail request without an audience included
  const savedRef = useRef<NewsPayload>({
    ...payloadOf(form),
    email: emailPayload(form.email, years),
  });
  // The e-mail request core refused, as it was sent: not sent again until it changes
  const refusedEmail = useRef<string | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  const can = view?.can ?? {};
  // Who decides the version waiting reads it and decides: an edit of theirs would start a new
  // draft beside it, and the approval would send out what they never saw
  const decides = Boolean(view?.pending && (can.decide || can.forward));
  const editable = (view ? can.write === true : true) && !decides;
  const published = Boolean(view?.live);
  const payload = useMemo(() => payloadOf(form), [form, payloadOf]);
  // Changed, but without an audience: core takes no such request, so it is not saved yet. A
  // member's, opened by their Leader and left as it was, is not a change
  const emailHeld =
    mails &&
    !emailWritable(form.email, emailRole) &&
    JSON.stringify(emailPayload(form.email, years)) !==
      JSON.stringify(savedRef.current.email ?? null);
  const unsaved =
    editable &&
    !stopped &&
    (Object.keys(newsMergePatch(savedRef.current, payload)).length > 0 ||
      emailHeld ||
      saveState === 'saving');
  const leaving = useUnsavedChanges(unsaved && Boolean(payload.title));

  /** Whether the e-mail request on the form is the one core refused. */
  const emailRefused = useCallback(
    () =>
      refusedEmail.current !== null &&
      refusedEmail.current === JSON.stringify(payloadOf(formRef.current).email),
    [payloadOf],
  );

  /** Saves what changed; whether nothing is left unsaved (but an e-mail request core refused). */
  const saveNow = useCallback(async (): Promise<boolean> => {
    const typed = payloadOf(formRef.current);
    let next = emailRefused() ? withoutEmail(typed) : typed;
    /** Sends the draft; when core refuses its e-mail request, the rest goes without it. */
    const send = async (write: (part: NewsPayload) => Promise<NewsView>) => {
      try {
        return await write(next);
      } catch (err) {
        if (!next.email || !isEmailRefusal(err)) throw err;
        refusedEmail.current = JSON.stringify(next.email);
        setEmailError(newsProblemMessage(err, 'E-posta isteği kaydedilemedi'));
        next = withoutEmail(next);
        return idRef.current && !Object.keys(newsMergePatch(savedRef.current, next)).length
          ? null
          : write(next);
      }
    };
    if (!next.title)
      return !idRef.current ? false : !Object.keys(newsMergePatch(savedRef.current, next)).length;
    if (!idRef.current) {
      setSaveState('saving');
      setSaveError(null);
      try {
        const created = await send((part) =>
          newsApi.create(
            createBody(part, kind, ownerRef.current || null) as Parameters<
              typeof newsApi.create
            >[0],
          ),
        );
        if (!created) return false;
        idRef.current = created.id;
        revisionRef.current = created.revision;
        // What was left out is core's default now: the surfaces, a duyuru's end
        const draft = created.draft;
        const adopted: NewsPayload = {
          ...next,
          surfaces: next.surfaces.length ? next.surfaces : [...(draft?.surfaces ?? [])],
          expiresAt: next.expiresAt ?? sameAsField(draft?.expiresAt),
        };
        savedRef.current = adopted;
        setForm((current) => ({
          ...current,
          surfaces: current.surfaces.length ? current.surfaces : [...(draft?.surfaces ?? [])],
          expiresAt: current.expiresAt || toDatetimeLocal(draft?.expiresAt),
        }));
        setWarnings(created.warnings ?? []);
        setSaveState('saved');
        onCreated(created);
        return true;
      } catch (err) {
        setSaveState('error');
        setSaveError(newsProblemMessage(err, 'Taslak kaydedilemedi'));
        return false;
      }
    }
    if (!Object.keys(newsMergePatch(savedRef.current, next)).length) return true;
    setSaveState('saving');
    setSaveError(null);
    try {
      const id = idRef.current;
      const answer = await send((part) =>
        newsApi.patchDraft(id, revisionRef.current, newsMergePatch(savedRef.current, part)),
      );
      setSaveState('saved');
      if (!answer) return true;
      revisionRef.current = answer.revision;
      savedRef.current = { ...savedRef.current, ...next };
      setWarnings(answer.warnings ?? []);
      onChanged(answer);
      return true;
    } catch (err) {
      const message = newsProblemMessage(err, 'Taslak kaydedilemedi');
      setSaveState('error');
      setSaveError(message);
      if (isStaleNews(err)) setStopped(message);
      return false;
    }
  }, [payloadOf, emailRefused, kind, onChanged, onCreated]);

  /** Saves now, after any save on its way: one at a time, each with the revision before it. */
  const persist = useCallback((): Promise<boolean> => {
    const run = saving.current.then(saveNow);
    saving.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }, [saveNow]);

  /**
   * Stops the autosave before an action on the record and waits for the save on its way: its
   * answer carries the revision the action names, and no later write lands after it. With
   * `save`, what was typed and not saved yet (the autosave's wait) is saved first, never lost.
   */
  const quietly = useCallback(
    async <T,>(run: () => Promise<T>, { save = false }: { save?: boolean } = {}): Promise<T> => {
      setActing(true);
      try {
        if (save) {
          if (!(await persist())) throw UNSAVED;
        } else {
          await saving.current;
        }
        return await run();
      } finally {
        setActing(false);
      }
    },
    [persist],
  );

  useEffect(() => {
    if (!editable || stopped || acting || !payload.title) return undefined;
    if (idRef.current && !Object.keys(newsMergePatch(savedRef.current, payload)).length) {
      return undefined;
    }
    const timer = window.setTimeout(() => void persist(), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [payload, ownerTeamId, editable, stopped, acting, persist]);

  /** Whether all that is typed now is in core's draft, the e-mail request included. */
  function typedSaved(): boolean {
    const { email } = formRef.current;
    const typed = payloadOf(formRef.current);
    if (Object.keys(newsMergePatch(savedRef.current, typed)).length) return false;
    const held =
      mails &&
      !emailWritable(email, emailRole) &&
      JSON.stringify(emailPayload(email, years)) !== JSON.stringify(savedRef.current.email ?? null);
    return !held && !emailRefused();
  }

  /**
   * Shows what the sites say now. The editor opens anew only when another version waits, with what
   * was typed saved first; what cannot be saved, or was typed while the record was read, stays on
   * the page, beside the new answers.
   */
  async function sitesChanged(message?: string) {
    onFlash(message ?? null);
    let moved = false;
    try {
      const read = await onRefreshSites();
      if (!read?.moved) return;
      moved = true;
      const saved = !editable || (await persist());
      await onRefreshSites({
        take: true,
        reopen: (now) =>
          !editable || (saved && now.revision >= revisionRef.current && typedSaved()),
      });
      if (!message) onFlash(VERSION_MOVED);
    } catch {
      // An answer that went through is shown already; one that did not says the page is old
      if (message) onFlash('Yanıt kaydedilmedi, sitelerin güncel hâli de okunamadı.');
      else if (moved) onFlash('Bekleyen sürüm değişti, güncel hâli okunamadı.');
    }
  }

  function update(change: Partial<NewsForm>) {
    setForm((current) => ({ ...current, ...change }));
    setActionError(null);
  }

  function updateEmail(change: Partial<NewsEmailForm>) {
    setForm((current) => ({ ...current, email: { ...current.email, ...change } }));
    setActionError(null);
    setEmailError(null);
  }

  /** Saves what was typed before a test mail; the record's id, or null when it is not all saved. */
  async function savedForTest(): Promise<string | null> {
    const saved = await persist();
    return saved && !emailRefused() ? idRef.current : null;
  }

  /** Runs a transition after the last change is saved; the editor opens anew on success. */
  async function transition(
    run: (id: string, revision: number) => Promise<NewsView>,
    done: (answer: NewsView) => string,
    fallback: string,
    /** Takes over a refusal it has its own answer to. */
    refused?: (err: unknown) => boolean,
  ) {
    setActionError(null);
    setActing(true);
    try {
      const saved = await persist();
      const id = idRef.current;
      if (!id || !saved) throw new Error('unsaved');
      const answer = await run(id, revisionRef.current);
      revisionRef.current = answer.revision;
      leaving.allowLeave();
      notify.success(done(answer));
      onReload();
    } catch (err) {
      if (isStaleNews(err)) {
        onReload(newsProblemMessage(err, fallback));
        return;
      }
      if (refused?.(err)) return;
      setActionError(
        err === EMAIL_REFUSED
          ? 'E-posta isteği kaydedilemedi; düzelt ya da kaldır.'
          : err instanceof Error && err.message === 'unsaved'
            ? idRef.current
              ? 'Son değişiklik kaydedilemedi; düzeltip yeniden dene.'
              : 'Önce başlık yaz; taslak kaydedilsin.'
            : newsProblemMessage(err, fallback),
      );
    } finally {
      setActing(false);
    }
  }

  const submitLabel = toLeader ? 'Lidere sun' : 'Onaya sun';
  // A record with no draft (a published one, or one taken off the sites) sends nothing until
  // something is changed: the button waits, and says why where it can be read on a phone too
  const submitWaits = Boolean(
    view && !view.draft && !view.pending && view.live && !can.submit && !unsaved && !stopped,
  );
  const blockers = [
    ...submitBlockers(form, { kind, published }),
    ...(mails ? emailBlockers(form.email, emailRole, news.email?.yearMembers) : []),
    ...(emailError && form.email.requested ? [emailError] : []),
  ];

  function submit() {
    if (stopped) return;
    if (blockers.length) {
      setActionError(blockers.join(' '));
      return;
    }
    void transition(
      async (id, revision) => {
        if (emailRefused()) throw EMAIL_REFUSED;
        return newsApi.submit(id, revision);
      },
      (answer) => submitted(answer, view),
      'Gönderilemedi',
      (err) => {
        const off = err instanceof ProblemError && err.code === 'news_email_off';
        if (off) askWithoutEmail();
        return off;
      },
    );
  }

  /** News e-mails were turned off after the draft asked for one: core sends it on only without. */
  function askWithoutEmail() {
    confirm({
      title: 'E-postasız gönderilsin mi?',
      description: 'E-posta gönderimi kapalı. Taslağın e-posta isteği kaldırılır.',
      actionLabel: submitLabel,
      destructive: false,
      onConfirm: async () => {
        const answer = await quietly(async () => {
          const id = idRef.current;
          if (!id) throw UNSAVED;
          const saved = await newsApi.patchDraft(id, revisionRef.current, { email: null });
          revisionRef.current = saved.revision;
          savedRef.current = { ...savedRef.current, email: null };
          updateEmail({ requested: false });
          return newsApi.submit(id, saved.revision);
        });
        leaving.allowLeave();
        notify.success(submitted(answer, view));
        onReload();
      },
      failure: (err) => newsProblemMessage(err, 'Gönderilemedi'),
    });
  }

  /** A decision on the version waiting: a note asked for (required to return or reject). */
  function decide(
    action: 'approve' | 'forward' | 'return' | 'reject',
    { leader }: { leader: boolean },
  ) {
    const pending = view?.pending;
    if (!view || !pending) return;
    const note = { value: '' };
    const title = pending.title || KIND_LABEL[kind];
    const self = isOwn(pending, userId);
    const asked = approvalTermsOf(pending);
    const terms: ApprovalTerms = { ...asked, surfaces: [...asked.surfaces] };
    const email = mails ? versionEmail(pending) : null;
    const answer: { mail: boolean | null } = { mail: null };
    const sites: ApprovalSites = {
      known: Boolean(news.sites || pending.surfaceOutcomes || pending.surfaceRequests?.length),
      now: sitesOf(pending),
      shown: () => undefined,
      read: async () => {
        const read = await onRefreshSites().catch(() => null);
        if (!read) return false;
        if (read.moved || read.pending?.id !== pending.id) return true;
        sites.now = sitesOf(read.pending);
        sites.shown(sites.now);
        return false;
      },
    };
    const passed: { email: ForwardEmail } = { email: { problem: FORWARD_COUNT_MISSING } };
    const questions = {
      approve: {
        title: `"${title}" onaylansın mı?`,
        description: self ? 'Kendi onayın olarak kaydedilecek.' : '',
        actionLabel: 'Onayla',
        done: 'Onaylandı',
        required: false,
      },
      forward: {
        title: `"${title}" YK'ya iletilsin mi?`,
        description: 'YK onayından sonra yayımlanır.',
        actionLabel: "YK'ya ilet",
        done: "YK'ya iletildi",
        required: false,
      },
      return: {
        title: `"${title}" geri gönderilsin mi?`,
        description: 'Yazar notu görür, düzeltip yeniden gönderir.',
        actionLabel: 'Geri gönder',
        done: 'Geri gönderildi',
        required: true,
      },
      reject: {
        title: `"${title}" reddedilsin mi?`,
        description: 'Yazar gerekçeyi görür.',
        actionLabel: 'Reddet',
        done: 'Reddedildi',
        required: true,
      },
    }[action];
    confirm({
      title: questions.title,
      description: questions.description,
      content: (
        <div className="space-y-3">
          {action === 'approve' ? (
            <ApprovalFields
              asked={asked}
              sites={sites}
              surfaceName={surfaceName}
              featuring={news.canApprove}
              newsId={view.id}
              onChange={(next) => Object.assign(terms, next)}
            />
          ) : null}
          {email && action === 'approve' ? (
            <NewsEmailDecision
              email={email}
              version={pending}
              newsId={view.id}
              kind={kind}
              news={news}
              names={view.emailTeams}
              sends={view.emailSends}
              onChange={(mail) => (answer.mail = mail)}
            />
          ) : null}
          {email && action === 'forward' ? (
            <NewsEmailForward
              email={email}
              version={pending}
              newsId={view.id}
              kind={kind}
              news={news}
              names={view.emailTeams}
              sends={view.emailSends}
              onChange={(next) => (passed.email = next)}
            />
          ) : null}
          <NoteField
            label={questions.required ? 'Gerekçe' : 'Not'}
            required={questions.required}
            onChange={(value) => {
              note.value = value;
            }}
          />
        </div>
      ),
      actionLabel: questions.actionLabel,
      destructive: action === 'reject',
      onConfirm: async () => {
        const text = note.value.trim();
        if (questions.required && !text) throw NOTE_MISSING;
        if (action === 'approve' && !terms.surfaces.length) throw SURFACE_MISSING;
        if (action === 'approve' && noneAccepted(terms.surfaces, sites.now.outcomes)) {
          // One may have accepted since: asked once more before it is refused here
          if (await sites.read()) {
            onReload(VERSION_MOVED);
            return;
          }
          if (noneAccepted(terms.surfaces, sites.now.outcomes)) throw NONE_ACCEPTED;
        }
        if (action === 'approve' && email && answer.mail === null) throw EMAIL_UNDECIDED;
        if (action === 'forward' && email && passed.email.problem)
          throw new EmailNotReady(passed.email.problem);
        let done = questions.done;
        // Kept on the page: a toast is gone before the sites left out are read
        let left: string | undefined;
        try {
          await quietly(async () => {
            if (action === 'approve') {
              const approved = await newsApi.approve(view.id, {
                versionId: pending.id,
                ...approvalBody(asked, terms),
                ...(email ? { email: { approved: answer.mail === true } } : {}),
                ...(text ? { note: text } : {}),
              });
              if (approved.warnings?.some((warning) => warning.code === 'news_email_off'))
                done = 'Onaylandı; e-posta gönderimi kapalı olduğu için e-posta gitmeyecek';
              const dropped = approved.warnings?.find(
                (warning) => warning.code === 'news_surfaces_dropped',
              );
              if (dropped) left = droppedSitesText(dropped, terms.surfaces, surfaceName);
            } else if (action === 'forward') {
              const { audience } = passed.email;
              if (audience) {
                await newsApi.forward(view.id, pending.id, text || undefined, audience);
              } else await newsApi.forward(view.id, pending.id, text || undefined);
            } else if (leader) {
              await (action === 'return' ? newsApi.leaderReturn : newsApi.leaderReject)(
                view.id,
                pending.id,
                text,
              );
            } else {
              await (action === 'return' ? newsApi.return : newsApi.reject)(
                view.id,
                pending.id,
                text,
              );
            }
          });
        } catch (err) {
          if (isStaleNews(err)) {
            onReload(newsProblemMessage(err, 'Karar kaydedilemedi'));
            return;
          }
          if (
            err instanceof ProblemError &&
            err.code === 'news_surface_not_accepted' &&
            (await sites.read())
          ) {
            onReload(VERSION_MOVED);
            return;
          }
          throw err;
        }
        leaving.allowLeave();
        notify.success(done);
        onReload(left);
      },
      failure: (err) =>
        err === NOTE_MISSING
          ? 'Gerekçe yaz.'
          : err === SURFACE_MISSING
            ? 'En az bir yayın yeri bırak.'
            : err === NONE_ACCEPTED
              ? NONE_ACCEPTED_TEXT
              : err === EMAIL_UNDECIDED
                ? 'E-posta için karar ver: e-postayla ya da postasız yayınla.'
                : err instanceof EmailNotReady
                  ? err.message
                  : newsProblemMessage(err, 'Karar kaydedilemedi'),
    });
  }

  function askWithdraw() {
    if (!view) return;
    confirm({
      title: 'Gönderim geri çekilsin mi?',
      description: `Sürüm taslağa döner; yeniden gönderebilirsin.${
        view.pending?.state === 'approved' && view.pending.approvedEmail
          ? ' E-postası da gitmez.'
          : ''
      }`,
      actionLabel: 'Geri çek',
      destructive: false,
      onConfirm: async () => {
        await quietly(() => newsApi.withdraw(view.id), { save: true });
        leaving.allowLeave();
        notify.success('Geri çekildi');
        onReload();
      },
      failure: (err) =>
        err === UNSAVED ? UNSAVED_TEXT : newsProblemMessage(err, 'Geri çekilemedi'),
    });
  }

  function askUnpublish() {
    if (!view) return;
    const note = { value: '' };
    confirm({
      title: `"${view.live?.title ?? KIND_LABEL[kind]}" yayından kaldırılsın mı?`,
      description: [
        'Sitelerden ve uygulamadan kalkar. Yeniden yayımlamak onaydan geçer.',
        takenOffText(view.emailSends),
      ]
        .filter(Boolean)
        .join(' '),
      content: <NoteField label="Not" onChange={(value) => (note.value = value)} />,
      actionLabel: 'Yayından kaldır',
      onConfirm: async () => {
        const done = await onRecord(
          () =>
            quietly(() => newsApi.unpublish(view.id, note.value.trim() || undefined), {
              save: true,
            }),
          'Kaldırılamadı',
        );
        if (!done) return;
        leaving.allowLeave();
        notify.success('Yayından kaldırıldı');
        onReload();
      },
      failure: (err) => (err === UNSAVED ? UNSAVED_TEXT : newsProblemMessage(err, 'Kaldırılamadı')),
    });
  }

  /** Runs an action on the record; when the record moved on meanwhile, opens it anew and says so. */
  async function onRecord(run: () => Promise<unknown>, fallback: string): Promise<boolean> {
    try {
      await run();
      return true;
    } catch (err) {
      if (err !== UNSAVED && movedOn(err)) {
        leaving.allowLeave();
        onReload(newsProblemMessage(err, fallback));
        return false;
      }
      throw err;
    }
  }

  function askRestrict() {
    const live = view?.live;
    if (!view || !live) return;
    const note = { value: '' };
    const current = restrictTermsOf(live);
    const chosen: RestrictTerms = { ...current, surfaces: [...current.surfaces] };
    confirm({
      title: `"${live.title || KIND_LABEL[kind]}" kısıtlansın mı?`,
      description: `Görünürlüğü yalnız azaltan değişiklik onay beklemeden yayına girer ve kayda düşer.${
        view.emailSends?.some(isYetToGo) ? ' Bekleyen e-posta yine gider.' : ''
      }`,
      content: (
        <div className="space-y-3">
          <RestrictFields
            current={current}
            surfaceName={surfaceName}
            featured={isFeaturedNow(live)}
            onChange={(next) => Object.assign(chosen, next)}
          />
          <NoteField label="Not" onChange={(value) => (note.value = value)} />
        </div>
      ),
      actionLabel: 'Kısıtla',
      onConfirm: async () => {
        if (!chosen.surfaces.length) throw SURFACE_MISSING;
        const body = restrictBody(current, chosen, note.value);
        if (!body) throw NOTHING_TO_RESTRICT;
        const done = await onRecord(
          () => quietly(() => newsApi.restrict(view.id, body), { save: true }),
          'Kısıtlanamadı',
        );
        if (!done) return;
        leaving.allowLeave();
        notify.success('Kısıtlandı');
        onReload();
      },
      failure: (err) =>
        err === SURFACE_MISSING
          ? 'En az bir yayın yeri bırak; tamamen kaldırmak için Yayından kaldır.'
          : err === NOTHING_TO_RESTRICT
            ? 'Bir değişiklik seç.'
            : err === UNSAVED
              ? UNSAVED_TEXT
              : newsProblemMessage(err, 'Kısıtlanamadı'),
    });
  }

  /** "E-postayı geri çek": the mail that has not gone; the News stays as it is. */
  function askWithdrawEmail() {
    if (!view) return;
    confirm({
      title: 'E-posta geri çekilsin mi?',
      description: `Haber yayında kalır, bekleyen e-posta gitmez.${
        view.pending?.state === 'approved'
          ? " Zamanlanmış onay düşer; sürümü Geçmiş'ten geri alıp yeniden göndermen gerekir."
          : ''
      }`,
      actionLabel: 'E-postayı geri çek',
      onConfirm: async () => {
        try {
          await quietly(() => newsApi.restrict(view.id, { withdrawEmail: true }), {
            save: editable,
          });
        } catch (err) {
          const code = err instanceof ProblemError ? err.code : undefined;
          // It went meanwhile, or nothing waits any more: the page shows an older state
          const late =
            code === 'news_email_already_sent'
              ? 'E-posta gitmiş; geri çekilemez.'
              : code === 'news_no_change'
                ? 'Geri çekilecek e-posta kalmamış.'
                : err !== UNSAVED && movedOn(err)
                  ? newsProblemMessage(err, 'E-posta geri çekilemedi')
                  : null;
          if (!late) throw err;
          leaving.allowLeave();
          onReload(late);
          return;
        }
        leaving.allowLeave();
        notify.success('E-posta geri çekildi');
        onReload();
      },
      failure: (err) =>
        err === UNSAVED ? UNSAVED_TEXT : newsProblemMessage(err, 'E-posta geri çekilemedi'),
    });
  }

  /** "Görseli kaldır": an image off every version and the sites at once, without approval. */
  function askRemoveImage() {
    if (!view || !removable.length) return;
    const chosen = { id: '' };
    const note = { value: '' };
    confirm({
      title: 'Görsel kaldırılsın mı?',
      description:
        'Görsel bütün sürümlerden ve yayındaysa sitelerden onay beklemeden kalkar, 7 gün içinde silinir ve bu kayda bir daha eklenemez. Geri alınamaz.',
      content: (
        <div className="space-y-3">
          <NewsRemoveImageFields
            images={removable}
            info={info}
            onChange={(id) => (chosen.id = id)}
          />
          <NoteField label="Gerekçe" onChange={(value) => (note.value = value)} />
        </div>
      ),
      actionLabel: 'Görseli kaldır',
      onConfirm: async () => {
        if (!chosen.id) throw IMAGE_MISSING;
        const done = await onRecord(
          () =>
            quietly(() => newsApi.removeMedia(view.id, chosen.id, note.value.trim() || undefined), {
              save: editable,
            }),
          'Görsel kaldırılamadı',
        );
        if (!done) return;
        leaving.allowLeave();
        notify.success('Görsel kaldırıldı');
        onReload();
      },
      failure: (err) =>
        err === IMAGE_MISSING
          ? 'Kaldırılacak görseli seç.'
          : err === UNSAVED
            ? UNSAVED_TEXT
            : newsProblemMessage(err, 'Görsel kaldırılamadı'),
    });
  }

  function askArchive(restore: boolean) {
    if (!view) return;
    const note = { value: '' };
    const title = shownVersion(view)?.title || KIND_LABEL[kind];
    confirm({
      title: restore ? `"${title}" arşivden çıkarılsın mı?` : `"${title}" arşivlensin mi?`,
      description: restore
        ? 'Kayıt yayına dönmez; yeniden yayımlamak için gönderilir ve YK onaylar.'
        : [
            'Bekleyen sürüm taslağa döner, zamanlanmış onay düşer, yayındaysa sitelerden kalkar.',
            takenOffText(view.emailSends),
          ]
            .filter(Boolean)
            .join(' '),
      content: <NoteField label="Not" onChange={(value) => (note.value = value)} />,
      actionLabel: restore ? 'Arşivden çıkar' : 'Arşivle',
      destructive: !restore,
      onConfirm: async () => {
        const text = note.value.trim() || undefined;
        const done = await onRecord(
          () =>
            quietly(() =>
              restore ? newsApi.unarchive(view.id, text) : newsApi.archive(view.id, text),
            ),
          restore ? 'Arşivden çıkarılamadı' : 'Arşivlenemedi',
        );
        if (!done) return;
        leaving.allowLeave();
        notify.success(restore ? 'Arşivden çıkarıldı' : 'Arşivlendi');
        onReload();
      },
      failure: (err) =>
        newsProblemMessage(err, restore ? 'Arşivden çıkarılamadı' : 'Arşivlenemedi'),
    });
  }

  function askTrash() {
    if (!view) return;
    confirm({
      title: `"${shownVersion(view)?.title || KIND_LABEL[kind]}" çöpe atılsın mı?`,
      description: 'Çöpteki kayıt 30 gün sonra silinir.',
      actionLabel: 'Çöpe at',
      onConfirm: async () => {
        await quietly(() => newsApi.trash(view.id, revisionRef.current));
        leaving.allowLeave();
        notify.success('Çöpe atıldı');
        onReload();
      },
      failure: (err) => newsProblemMessage(err, 'Çöpe atılamadı'),
    });
  }

  async function openPreview(which: 'latest' | 'pending') {
    setPreview({ which, data: null });
    try {
      if (which === 'latest' && editable && idRef.current) await persist();
      const id = idRef.current;
      if (!id) {
        setPreview({
          which,
          data: {
            title: payload.title,
            summary: payload.summary,
            body: payload.body,
            cover: payload.cover,
            gallery: payload.gallery,
            attachments: payload.attachments,
            links: payload.links,
            cta: payload.cta,
            author: teamLabel(ownerTeam),
            publishAt: payload.publishAt,
            expiresAt: payload.expiresAt,
          },
        });
        return;
      }
      setPreview({ which, data: await newsApi.preview(id, which) });
    } catch (err) {
      setPreview({ which, data: null, error: newsProblemMessage(err, 'Önizleme açılamadı') });
    }
  }

  const ownerTeam =
    view?.ownerTeam ?? news.writableTeams.find((team) => team.id === ownerTeamId) ?? null;
  const statuses = view ? viewStatuses(view) : (['draft'] as const);
  const pending = view?.pending ?? null;
  const leaderDecision = Boolean(can.forward && pending?.state === 'leader_review');
  const missingAlt = galleryWithoutAlt(form);
  const selectedSurfaces = form.surfaces;
  const listedSurfaces = surfaceOptions(news);
  const surfaceChoices = [
    ...listedSurfaces,
    ...selectedSurfaces
      .filter((key) => !listedSurfaces.some((surface) => surface.key === key))
      .map((key) => ({ key, name: surfaceName(key) })),
  ];
  // The Teams a new record is written for: those the person writes for; YK and ADMIN
  // (news:manage) every Team besides (core's createAccess)
  const ownerChoices = [
    ...news.writableTeams.map((team) => ({ id: team.id, label: teamLabel(team) })),
    ...(news.canManage
      ? options.teams
          .filter((team) => !news.writableTeams.some((own) => own.id === team.id))
          .map((team) => ({ id: team.id, label: team.label }))
      : []),
  ];
  const chosenEvent = options.events.find((event) => event.id === form.eventId);
  const teamItems = [
    ...options.teams
      .filter((team) => team.id !== (view?.ownerTeamId ?? ownerTeamId))
      .map((team) => ({ value: team.id, label: team.label })),
    ...form.relatedTeamIds
      .filter((id) => !options.teams.some((team) => team.id === id))
      .map((id) => ({ value: id, label: 'Başka ekip' })),
  ];
  const lastDecided = view?.lastDecided;
  const teamName = teamNamer(options.teams, view?.emailTeams);
  const yearLabel = yearLabeler([news.email?.yearMembers], options.seasons);
  const pendingMail = mails ? versionEmail(pending) : null;
  const mailRequest = pendingMail ? (
    <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
      {pending?.approval ? 'Onaylanan e-posta' : 'E-posta istiyor'}:{' '}
      {[
        audienceText(pendingMail.audience, teamName, yearLabel),
        formatText(pendingMail.format, news.email?.summary ? undefined : 'full'),
      ].join(' · ')}
    </p>
  ) : null;

  const notices = (
    <>
      {flash ? <FlashNotice flash={flash} /> : null}
      {stopped ? (
        <Notice
          tone="danger"
          title={stopped}
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={BUTTON_TEXT}
              onClick={() => {
                leaving.allowLeave();
                onReload();
              }}
            >
              <RotateCw aria-hidden />
              Yenile
            </Button>
          }
        />
      ) : null}
      {lastDecided && (lastDecided.state === 'returned' || lastDecided.state === 'rejected') ? (
        <Notice
          tone="warning"
          title={lastDecided.state === 'returned' ? 'Geri gönderildi' : 'Reddedildi'}
        >
          {lastDecided.decisionNote ? (
            <p className={TEXT_SECONDARY}>{lastDecided.decisionNote}</p>
          ) : null}
        </Notice>
      ) : null}
      {view?.inscribed?.failingSince ? (
        <Notice tone="warning" title="Yayın bekliyor">
          <p className={TEXT_SECONDARY}>
            {when(view.inscribed.failingSince)} tarihinden beri sitelere yazılamıyor; yeniden
            deneniyor.
          </p>
        </Notice>
      ) : null}
      {view?.draft && pending && editable ? (
        <Notice tone="info" title="Onaydaki sürüm duruyor">
          <p className={TEXT_SECONDARY}>Bu taslağı gönderirsen onun yerine geçer.</p>
          {mailRequest}
        </Notice>
      ) : null}
    </>
  );

  const decisionPanel =
    decides && pending ? (
      <Card className="flex-row flex-wrap items-center gap-3 p-3" role="region" aria-label="Karar">
        <div className="min-w-48 flex-1 space-y-0.5">
          <p className="text-foreground text-sm font-medium">
            {leaderDecision ? 'Ön onayını bekliyor' : 'Onayını bekliyor'}
            {pending.submittedAt ? ` · ${when(pending.submittedAt)}` : ''}
          </p>
          {pending.submittedBy ? (
            <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
              Gönderen: {personName(view?.people, pending.submittedBy)}
              {pending.leaderReviewedBy
                ? ` · Ön onay: ${personName(view?.people, pending.leaderReviewedBy)}`
                : ''}
            </p>
          ) : null}
          {pending.changeNote ? (
            <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
              Değişiklik notu: {pending.changeNote}
            </p>
          ) : null}
          {mailRequest}
          {!leaderDecision && isOwn(pending, userId) ? (
            <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
              Kendi onayın olarak kaydedilecek.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={BUTTON_TEXT}
            onClick={() => void openPreview('pending')}
          >
            <Eye aria-hidden />
            Bekleyen sürüm
          </Button>
          {view?.live ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={BUTTON_TEXT}
              aria-expanded={showDiff}
              onClick={() => setShowDiff((open) => !open)}
            >
              <GitCompare aria-hidden />
              {showDiff ? 'Farkı gizle' : 'Yayındakiyle farkı'}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={BUTTON_TEXT}
            onClick={() => decide('return', { leader: leaderDecision })}
          >
            <CornerUpLeft aria-hidden />
            Geri gönder
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={BUTTON_TEXT}
            onClick={() => decide('reject', { leader: leaderDecision })}
          >
            <X aria-hidden />
            Reddet
          </Button>
          <Button
            type="button"
            size="sm"
            variant="primary"
            className={BUTTON_TEXT}
            onClick={() =>
              decide(leaderDecision ? 'forward' : 'approve', { leader: leaderDecision })
            }
          >
            {leaderDecision ? <Send aria-hidden /> : <Check aria-hidden />}
            {leaderDecision ? "YK'ya ilet" : 'Onayla'}
          </Button>
        </div>
        {showDiff && view?.live ? (
          <div className="border-border-subtle w-full border-t pt-3">
            <NewsDiff
              newsId={view.id}
              from={view.live.number}
              to={pending.number}
              surfaceName={surfaceName}
            />
          </div>
        ) : null}
      </Card>
    ) : null;

  // Narrowing and taking off are for a News on the surfaces; the archive for YK and ADMIN
  const onSurfaces = view?.publication === 'live';
  const restricts = Boolean(can.restrict && onSurfaces && view?.live);
  const unpublishes = Boolean(can.unpublish && onSurfaces);
  const archives = Boolean(can.archive && view?.publication !== 'archived' && !view?.trashedAt);
  const unarchives = Boolean(can.unarchive && view?.publication === 'archived');
  const removesImage = removable.length > 0;
  const sharesLive = Boolean(onSurfaces && view?.live);
  const commands =
    view &&
    (can.withdraw ||
      restricts ||
      unpublishes ||
      archives ||
      unarchives ||
      removesImage ||
      sharesLive ||
      can.trash) ? (
      <CommandBar label={`${KIND_LABEL[kind]} komutları`}>
        {sharesLive ? (
          <Command
            icon={ImageDown}
            label="Instagram için hazırla"
            onClick={() => setInstagram(true)}
          />
        ) : null}
        {can.withdraw ? <Command icon={Undo2} label="Geri çek" onClick={askWithdraw} /> : null}
        {restricts ? <Command icon={ListFilter} label="Kısıtla" onClick={askRestrict} /> : null}
        {unpublishes ? (
          <Command icon={ArchiveX} label="Yayından kaldır" onClick={askUnpublish} />
        ) : null}
        {archives ? (
          <Command icon={Archive} label="Arşivle" onClick={() => askArchive(false)} />
        ) : null}
        {unarchives ? (
          <Command icon={ArchiveRestore} label="Arşivden çıkar" onClick={() => askArchive(true)} />
        ) : null}
        {removesImage ? (
          <Command icon={ImageOff} label="Görseli kaldır" onClick={askRemoveImage} />
        ) : null}
        {can.trash ? <Command icon={Trash2} label="Çöpe at" onClick={askTrash} /> : null}
      </CommandBar>
    ) : null;

  const instagramDrawer =
    view && sharesLive ? (
      <NewsInstagramDrawer newsId={view.id} open={instagram} onClose={() => setInstagram(false)} />
    ) : null;

  const statusRow = (
    <div className="flex flex-wrap items-center gap-2">
      {statuses.map((status) => (
        <StatusChip
          key={status}
          kind={NEWS_STATUS[status].chip}
          label={NEWS_STATUS[status].label}
        />
      ))}
      <span className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
        {KIND_LABEL[kind]} · {teamLabel(ownerTeam)}
      </span>
    </div>
  );

  const sends = view?.emailSends?.length ? (
    <NewsEmailSends
      sends={view.emailSends}
      teamName={teamName}
      yearLabel={yearLabel}
      linked={news.canApprove || news.canManage || news.canReadAll}
      stillGoing={sendsOn(view)}
      onRefresh={onRefreshSends}
      onWithdraw={canWithdrawEmail(view) ? askWithdrawEmail : undefined}
    />
  ) : null;

  const siteRequests = view ? (
    <NewsSiteRequests
      view={view}
      news={news}
      surfaceName={surfaceName}
      onAnswered={(answer) => {
        onSiteAnswer(answer);
        return sitesChanged();
      }}
      onStale={(message) => sitesChanged(message)}
      onRefresh={() => sitesChanged()}
    />
  ) : null;

  const previewPane = preview ? (
    preview.error ? (
      <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
        {preview.error}
      </p>
    ) : preview.data ? (
      <NewsPreview kind={kind} data={preview.data} info={info} />
    ) : (
      <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Önizleme hazırlanıyor…</p>
    )
  ) : null;

  // Who may not write this record reads it, and decides it if it is theirs to decide
  if (!editable) {
    return (
      <div className="flex flex-col gap-4">
        {commands}
        {statusRow}
        {notices}
        {decisionPanel ?? mailRequest}
        {siteRequests}
        {sends}
        {previewPane ?? (
          <ReadOnlyPreview
            view={view}
            version={decides ? (view?.pending ?? null) : shownVersion(view)}
            kind={kind}
            info={info}
          />
        )}
        {confirmDialog}
        {instagramDrawer}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {commands}
      {statusRow}
      {notices}
      {view?.draft ? null : mailRequest}
      {siteRequests}
      {sends}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          {previewPane ?? (
            <>
              <Counted
                label="Başlık"
                id={`${ids}-title`}
                value={form.title}
                max={NEWS_LIMITS.title}
              >
                <Field
                  id={`${ids}-title`}
                  value={form.title}
                  maxLength={NEWS_LIMITS.title}
                  onChange={(event) => update({ title: event.target.value })}
                  className="text-base font-semibold"
                />
              </Counted>
              <Counted
                label="Özet"
                id={`${ids}-summary`}
                value={form.summary}
                max={NEWS_LIMITS.summary}
              >
                <TextArea
                  id={`${ids}-summary`}
                  rows={2}
                  value={form.summary}
                  maxLength={NEWS_LIMITS.summary}
                  onChange={(event) => update({ summary: event.target.value })}
                />
              </Counted>
              <div className="space-y-1">
                <FieldLabel>İçerik</FieldLabel>
                <RichTextEditor
                  label="İçerik"
                  value={form.body}
                  onChange={(body) => update({ body })}
                  uploadImage={(file) => uploadBodyImage(file, add)}
                  onImageAdded={(image) =>
                    setForm((current) => ({
                      ...current,
                      bodyImages: [
                        ...current.bodyImages.filter((row) => row.id !== image.id),
                        image,
                      ],
                    }))
                  }
                />
              </div>
              <Section title="Galeri" level={2}>
                <div className="space-y-2 pt-3">
                  <NewsGalleryField
                    value={form.gallery}
                    onChange={(gallery) => update({ gallery })}
                    info={info}
                    onUploaded={add}
                  />
                  {missingAlt ? (
                    <p className={`text-warning ${TEXT_SECONDARY}`}>
                      {missingAlt} fotoğrafın açıklaması yok.
                    </p>
                  ) : null}
                </div>
              </Section>
              <Section title="Dosyalar" level={2}>
                <div className="pt-3">
                  <NewsAttachmentsField
                    value={form.attachments}
                    onChange={(attachments) => update({ attachments })}
                    info={info}
                    onUploaded={add}
                  />
                </div>
              </Section>
              <Section title="Bağlantılar" level={2}>
                <div className="space-y-3 pt-3">
                  <NewsLinksField value={form.links} onChange={(links) => update({ links })} />
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                    <Labelled label="Düğme yazısı">
                      <Field
                        value={form.ctaLabel}
                        maxLength={NEWS_LIMITS.ctaLabel}
                        placeholder="Başvur"
                        onChange={(event) => update({ ctaLabel: event.target.value })}
                      />
                    </Labelled>
                    <Labelled label="Düğme adresi">
                      <Field
                        value={form.ctaHref}
                        inputMode="url"
                        placeholder="https://…"
                        onChange={(event) => update({ ctaHref: event.target.value })}
                      />
                    </Labelled>
                  </div>
                </div>
              </Section>
              {published ? (
                <label className="block space-y-1">
                  <FieldLabel>Değişiklik notu</FieldLabel>
                  <TextArea
                    aria-label="Değişiklik notu"
                    rows={2}
                    value={form.changeNote}
                    maxLength={NEWS_LIMITS.changeNote}
                    onChange={(event) => update({ changeNote: event.target.value })}
                  />
                  <span className={`text-subtle-foreground block ${TEXT_SECONDARY}`}>
                    {view?.publication === 'live'
                      ? 'Gönderince onaya gider; o zamana kadar yayındaki hâli kalır.'
                      : 'Sitelerde değil. Gönderince onaya gider; onaylanınca yeniden yayımlanır.'}
                    {can.restrict && view?.publication === 'live'
                      ? ' Yalnız daraltan değişiklik (yayın yeri çıkarmak, bitişi öne almak, görsel ya da dosya kaldırmak) onaysız hemen yayına girer.'
                      : ''}
                  </span>
                </label>
              ) : null}
            </>
          )}
        </div>
        <div className="flex h-fit flex-col gap-4">
          <SideSection title="Yayın">
            {view ? null : (
              <Labelled label="Ekip">
                <Select
                  aria-label="Ekip"
                  value={ownerTeamId}
                  onChange={(event) => {
                    setOwnerTeamId(event.target.value);
                    // Who may be mailed follows the Team written for
                    updateEmail(NO_AUDIENCE);
                  }}
                >
                  {news.canManage ? <option value="">SKY LAB (kulüp)</option> : null}
                  {ownerChoices.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.label}
                    </option>
                  ))}
                </Select>
              </Labelled>
            )}
            <fieldset className="space-y-1.5">
              <legend className="text-muted-foreground mb-1 text-[13px]/5 font-medium">
                Yayın yeri
              </legend>
              {surfaceChoices.map((surface) => {
                const asks = asksSite(surface.key, news, view ? view.ownerTeamId : ownerTeamId);
                return (
                  <div key={surface.key}>
                    <label className="text-secondary-foreground flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={selectedSurfaces.includes(surface.key)}
                        aria-describedby={asks ? `${ids}-asks-${surface.key}` : undefined}
                        onCheckedChange={(checked) =>
                          update({
                            surfaces: checked
                              ? [...selectedSurfaces, surface.key]
                              : selectedSurfaces.filter((key) => key !== surface.key),
                          })
                        }
                      />
                      {surface.name}
                    </label>
                    {asks ? (
                      <p
                        id={`${ids}-asks-${surface.key}`}
                        className={`text-subtle-foreground pl-6 ${TEXT_SECONDARY}`}
                      >
                        Ekibin Lideri kabul ederse yayımlanır.
                      </p>
                    ) : null}
                  </div>
                );
              })}
              {!view && !selectedSurfaces.length ? (
                <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
                  Seçmezsen ekibin siteleri, ana site ve SkyApp seçilir.
                </p>
              ) : null}
            </fieldset>
            <DatePicker
              label="Yayın zamanı"
              value={form.publishAt}
              onChange={(publishAt) => update({ publishAt })}
            />
            <p className={`text-subtle-foreground -mt-2 ${TEXT_SECONDARY}`}>
              Boşsa onaylanınca yayımlanır.
            </p>
            <DatePicker
              label={kind === 'duyuru' ? 'Bitiş' : 'Bitiş (isteğe bağlı)'}
              value={form.expiresAt}
              onChange={(expiresAt) => update({ expiresAt })}
            />
            {kind === 'duyuru' && !view ? (
              <p className={`text-subtle-foreground -mt-2 ${TEXT_SECONDARY}`}>
                Boşsa yayından 30 gün sonra.
              </p>
            ) : null}
            {featured ? (
              <>
                <DatePicker
                  label="Öne çıkarma bitişi"
                  value={form.featuredUntil}
                  onChange={(featuredUntil) => update({ featuredUntil })}
                />
                <NewsFeaturedCount newsId={view?.id} />
              </>
            ) : null}
          </SideSection>
          {mails ? (
            <SideSection title="E-posta">
              <NewsEmailFields
                value={form.email}
                role={emailRole}
                held={emailHeld}
                year={news.email?.yearMembers}
                teams={emailTeams(news, emailRole, options.teams)}
                named={view?.emailTeams}
                own={versionEmail(shownVersion(view))?.audience}
                newsId={view?.id ?? null}
                sends={view?.emailSends}
                title={payload.title}
                summarySends={news.email?.summary === true}
                error={emailError}
                prepare={savedForTest}
                onChange={updateEmail}
              />
            </SideSection>
          ) : null}
          <SideSection title="Kapak">
            <NewsCoverField
              value={form.cover}
              onChange={(cover) => update({ cover })}
              info={info}
              onUploaded={add}
            />
          </SideSection>
          <SideSection title="Bağlar">
            <Labelled label="Etkinlik">
              <Select
                aria-label="Etkinlik"
                value={form.eventId}
                onChange={(event) => {
                  const eventId = event.target.value;
                  const chosen = options.events.find((row) => row.id === eventId);
                  update({
                    eventId,
                    // The Event's Season, when none is chosen yet
                    seasonId: form.seasonId || chosen?.seasonId || '',
                  });
                }}
              >
                <option value="">Yok</option>
                {form.eventId && !chosenEvent ? (
                  <option value={form.eventId}>Seçili etkinlik</option>
                ) : null}
                {options.events.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                    {row.startDate ? ` · ${when(row.startDate)}` : ''}
                  </option>
                ))}
              </Select>
            </Labelled>
            <Labelled label="Yıl">
              <Select
                aria-label="Yıl"
                value={form.seasonId}
                onChange={(event) => update({ seasonId: event.target.value })}
              >
                <option value="">Yok</option>
                {form.seasonId && !options.seasons.some((row) => row.id === form.seasonId) ? (
                  <option value={form.seasonId}>Seçili yıl</option>
                ) : null}
                {options.seasons.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </Select>
            </Labelled>
            <Labelled label="Form bağlantısı">
              <Field
                aria-label="Form bağlantısı"
                value={form.formUrl}
                inputMode="url"
                placeholder="https://…"
                onChange={(event) => update({ formUrl: event.target.value })}
              />
              {chosenEvent?.formUrl && chosenEvent.formUrl !== form.formUrl ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className={BUTTON_TEXT}
                  onClick={() => update({ formUrl: chosenEvent.formUrl ?? '' })}
                >
                  Etkinliğin formunu kullan
                </Button>
              ) : null}
            </Labelled>
            <Labelled label="İlgili ekipler">
              <MultiSelect
                aria-label="İlgili ekipler"
                items={teamItems}
                value={form.relatedTeamIds}
                placeholder="Ekip seç"
                emptyText="Ekip yok"
                onValueChange={(relatedTeamIds) =>
                  update({ relatedTeamIds: relatedTeamIds.slice(0, NEWS_LIMITS.relatedTeams) })
                }
              />
            </Labelled>
            <Labelled label="Etiketler" hint={`Virgülle ayır; en çok ${NEWS_LIMITS.tags}.`}>
              <Field
                aria-label="Etiketler"
                value={tagsText}
                onChange={(event) => {
                  setTagsText(event.target.value);
                  update({ tags: parseTags(event.target.value).slice(0, NEWS_LIMITS.tags) });
                }}
              />
            </Labelled>
          </SideSection>
          <SideSection title="Arama ve paylaşım">
            <Labelled label="Arama başlığı" hint="Boşsa başlık kullanılır.">
              <Field
                aria-label="Arama başlığı"
                value={form.metaTitle}
                maxLength={NEWS_LIMITS.metaTitle}
                onChange={(event) => update({ metaTitle: event.target.value })}
              />
            </Labelled>
            <Labelled label="Arama açıklaması" hint="Boşsa özet kullanılır.">
              <TextArea
                aria-label="Arama açıklaması"
                rows={2}
                value={form.metaDescription}
                maxLength={NEWS_LIMITS.metaDescription}
                onChange={(event) => update({ metaDescription: event.target.value })}
              />
            </Labelled>
            <Labelled label="Künye" hint="Ör. Fotoğraflar: Ad Soyad">
              <Field
                aria-label="Künye"
                value={form.credits}
                maxLength={NEWS_LIMITS.credits}
                onChange={(event) => update({ credits: event.target.value })}
              />
            </Labelled>
          </SideSection>
        </div>
      </div>
      <div
        role="region"
        aria-label="Kaydetme ve gönderme"
        className="border-border-subtle bg-background/95 sticky bottom-0 z-20 -mx-1 flex flex-wrap items-center justify-end gap-2 border-t px-1 py-2 backdrop-blur"
      >
        <div className="mr-auto flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <SaveStatus state={saveState} error={saveError ?? undefined} />
            {!payload.title && !view ? (
              <span className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
                Başlık yazınca kaydedilir.
              </span>
            ) : null}
          </div>
          {warnings.map((warning) => (
            <span key={warning.code} className={`text-warning ${TEXT_SECONDARY}`}>
              {warningText(warning)}
            </span>
          ))}
          {actionError ? (
            <span role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
              {actionError}
            </span>
          ) : null}
          {submitWaits ? (
            <span className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
              {view?.publication === 'live'
                ? 'Bir değişiklik yapınca onaya gönderebilirsin.'
                : view?.publication === 'expired'
                  ? 'Yeniden yayımlamak için bitişi ileri al, değişiklik notu yaz, sonra onaya sun.'
                  : 'Yeniden yayımlamak için değişiklik notu yaz, sonra onaya sun.'}
            </span>
          ) : null}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={BUTTON_TEXT}
          aria-pressed={preview?.which === 'latest'}
          onClick={() => (preview ? setPreview(null) : void openPreview('latest'))}
        >
          {preview ? <PenLine aria-hidden /> : <Eye aria-hidden />}
          {preview ? 'Düzenle' : 'Önizle'}
        </Button>
        {!view || can.submit || !view.draft ? (
          <Button
            type="button"
            size="sm"
            variant="primary"
            className={BUTTON_TEXT}
            disabled={acting || Boolean(stopped) || (view ? !can.submit && !unsaved : false)}
            title={blockers.length ? blockers.join(' ') : undefined}
            onClick={submit}
          >
            <Send aria-hidden />
            {acting ? 'Gönderiliyor…' : submitLabel}
          </Button>
        ) : null}
      </div>
      {confirmDialog}
      {instagramDrawer}
      {leaving.dialog}
    </div>
  );
}

/** A write's warning in the editor's words. */
function warningText(warning: NewsWarning): string {
  switch (warning.code) {
    case 'news_body_images_removed':
      return 'İçerikteki bazı görseller kaldırıldı: açıklaması olmayan ya da bu kayda yüklenmemiş görsel gösterilmez.';
    case 'news_alt_missing':
      return `${warning.count ?? ''} fotoğrafın açıklaması yok.`.trim();
    case 'news_alt_is_file_name':
      return 'Bir görselin açıklaması yalnız dosya adı; ne gösterdiğini yaz.';
    case 'news_file_scanning':
      return 'Dosyalar taranıyor; tarama bitince yayına girer.';
    case 'news_media_left_out':
      return 'Artık kullanılamayan görsel ya da dosyalar taslaktan çıkarıldı.';
    default:
      return warning.detail ?? '';
  }
}

/** The record as its readers would get it, for who reads it without writing it. */
function ReadOnlyPreview({
  view,
  version,
  kind,
  info,
}: {
  view: NewsView | null;
  version: NewsVersion | null;
  kind: NewsKind;
  info: ReturnType<typeof useMediaInfo>['info'];
}) {
  if (!version) return null;
  return (
    <NewsPreview
      kind={kind}
      info={info}
      data={{
        title: version.title,
        summary: version.summary,
        body: bodyToHtml(version.body),
        cover: version.cover,
        gallery: version.gallery,
        attachments: version.attachments,
        links: version.links,
        cta: version.cta,
        author: teamLabel(view?.ownerTeam),
        publishAt: version.publishAt,
        expiresAt: version.expiresAt,
      }}
    />
  );
}
