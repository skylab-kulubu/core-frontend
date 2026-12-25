'use client';

import { Button, FilterPills, MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Award as AwardIcon,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { RowMenu } from '@/components/chrome/ListPage';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { ReadFailure, useRead } from '@/components/scheduling/CompetitionAdjustments';
import {
  CompetitionAwardCertificates,
  type AwardCertificateRights,
} from '@/components/scheduling/CompetitionAwardCertificates';
import { MemberNames, namedList, unanswered } from '@/components/scheduling/CompetitionResults';
import { awardsApi, rankWords, type Award, type AwardChange } from '@/lib/api/competition-awards';
import {
  entrantWords,
  formatPoints,
  type Competition,
  type EntrantWords,
  type Leaderboard,
  type LeaderboardRow,
} from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { coreProblemMessage } from '@/lib/core-problems';
import { UNDO_HINT, useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

const TITLE_MAX = 200;
const RANK_MAX = 10_000;
const TITLE_REQUIRED = 'Ödülün adını yaz.';
const RANKS_INVALID = 'Dereceleri 1 ile 10000 arasında yaz; son derece ilk dereceden küçük olamaz.';

type NameOf = (entrantId: string) => string;

/** core's reason for a refused write, with the codes the panel can say better. */
function awardProblem(err: unknown, fallback: string): string {
  if (unanswered(err)) return 'Yanıt gelmedi; değişiklik yazılmış olabilir. Listeyi denetle.';
  if (err instanceof ProblemError) {
    switch (err.code) {
      case 'own_entrant':
        return 'Kendine ya da takımına ödül veremez, verileni geri alamazsın; başka bir yönetici yapar.';
      case 'unknown_entrant':
        return 'Artık yarışmada değil; ödül verilemez. Liste yenilendi.';
      case 'award_not_found':
        return 'Bu ödül bu arada silinmiş ya da arşivlenmiş; liste yenilendi.';
      case 'award_published':
        return 'Bu ödül bu arada ilan edilmiş; silinmez, arşivleyebilirsin.';
      case 'competition_status':
        return 'Yarışmanın durumu buna izin vermiyor.';
    }
  }
  return coreProblemMessage(err, fallback);
}

/** Who a range goes to in the ranking as it is; null while nobody has a score. */
function holdersNow(award: Award, rows: LeaderboardRow[]): LeaderboardRow[] | null {
  const ranked = rows.filter((row) => row.score !== null && row.rank !== null);
  if (!ranked.length) return null;
  const [from, to] = [award.rankFrom ?? 0, award.rankTo ?? 0];
  return ranked.filter((row) => from <= Number(row.rank) && Number(row.rank) <= to);
}

/**
 * What the competition's published result gives: Awards by place and by hand, and their
 * certificates. Nothing over a core without Awards.
 */
export function CompetitionAwards({
  competition,
  board,
  canManage,
  certificateRights,
  nameOf,
  onChanged,
}: {
  competition: Competition;
  /** The ranking as it is, of several Stages the last one's; null until it is read. */
  board: Leaderboard | null;
  canManage: boolean;
  certificateRights: AwardCertificateRights;
  nameOf: NameOf;
  /** Reads the competition again: an Award changes what is left to publish. */
  onChanged: () => Promise<unknown>;
}) {
  const id = competition.id;
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const load = useCallback(() => awardsApi.list(id), [id]);
  const awards = useRead<Award[]>(load, true, competition);
  const [form, setForm] = useState<AwardTarget | null>(null);
  const [giving, setGiving] = useState<string | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One write at a time: the next one goes by the list the last one left
  const busy = useRef(false);

  const missing = awards.error instanceof ProblemError && awards.error.status === 404;
  const editable = canManage && competition.status !== 'cancelled';
  const all = awards.found ?? [];
  const live = all.filter((one) => !one.archivedAt);
  const archived = all.filter((one) => one.archivedAt);
  if (missing) return null;

  const words = entrantWords(competition.entrantMode);
  const changed = () => Promise.all([awards.read(), onChanged()]);

  /** A write that asks nothing; what is wrong with it is said above the list. */
  async function run(work: () => Promise<unknown>, failure: string, done?: string) {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    // Its button may go away with what it did
    const pressed = document.activeElement;
    try {
      await work();
      if (done) notify.success(done);
      if (done && pressed === document.activeElement) awards.place.current?.focus();
      await changed();
    } catch (err) {
      await changed();
      setError(awardProblem(err, failure));
    } finally {
      busy.current = false;
    }
  }

  const move = (award: Award, to: Award) =>
    run(() => awardsApi.update(id, award.id, { position: to.position }), 'Ödül taşınamadı');

  function askRemove(award: Award) {
    confirm({
      title: `"${award.title}" silinsin mi?`,
      description: award.recipients.length
        ? 'Kime verildiği de silinir; geri alınmaz.'
        : 'Geri alınmaz.',
      actionLabel: 'Ödülü sil',
      failure: (err) => awardProblem(err, 'Ödül silinemedi'),
      focusAfter: () => awards.place.current,
      onConfirm: async () => {
        try {
          await awardsApi.remove(id, award.id);
        } finally {
          await changed();
        }
        notify.success(`"${award.title}" silindi`);
      },
    });
  }

  function askArchive(award: Award) {
    confirm({
      title: `"${award.title}" arşivlensin mi?`,
      description: `Sonraki ilanlara girmez; ilan edilmiş sürümlerde kalır. ${UNDO_HINT}`,
      actionLabel: 'Arşivle',
      failure: (err) => awardProblem(err, 'Ödül arşivlenemedi'),
      focusAfter: () => awards.place.current,
      onConfirm: async () => {
        try {
          await awardsApi.archive(id, award.id);
        } finally {
          await changed();
        }
        notify.undoable(
          `"${award.title}" arşivlendi`,
          async () => {
            await awardsApi.restore(id, award.id);
            await changed();
          },
          `"${award.title}" geri alındı`,
        );
      },
    });
  }

  return (
    <>
      {editable || live.length || awards.error ? (
        <div ref={awards.place} tabIndex={-1} className="outline-hidden">
          <ObjectCard
            title="Ödüller"
            action={
              editable && awards.found ? (
                <Button
                  className={BUTTON_TEXT}
                  size="sm"
                  variant="outline"
                  onClick={() => setForm({ award: null })}
                >
                  <Plus aria-hidden />
                  Ödül ekle
                </Button>
              ) : undefined
            }
          >
            {awards.error ? (
              <ReadFailure
                message={coreProblemMessage(awards.error, 'Ödüller yüklenemedi')}
                onRetry={awards.retry}
              />
            ) : null}
            {error ? <DrawerProblem>{error}</DrawerProblem> : null}
            {live.length && competition.latestResult ? (
              <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                İlan edilen sürümdeki ödüller değişmez; değişiklik yeni sürüm ilan edilince görünür.
              </p>
            ) : null}
            {awards.found === null ? (
              awards.error ? null : (
                <PageSkeleton variant="list" />
              )
            ) : live.length ? (
              <ul aria-label="Ödüller" className="divide-border-subtle divide-y">
                {live.map((award, index) => (
                  <li key={award.id} className="flex items-start gap-3 py-2 text-sm">
                    <div className="min-w-0 flex-1 space-y-1 break-words">
                      <p className="text-foreground flex items-start gap-1.5 font-medium">
                        <AwardIcon className="text-warning mt-0.5 size-4 shrink-0" aria-hidden />
                        <span className="min-w-0">{award.title}</span>
                      </p>
                      <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
                        {award.kind === 'manual'
                          ? 'Elle verilir'
                          : rankWords(award.rankFrom, award.rankTo)}
                      </p>
                      {award.kind === 'manual' ? (
                        <Recipients
                          award={award}
                          board={board}
                          several={competition.stages.length > 1}
                          nameOf={nameOf}
                          onTake={
                            editable
                              ? (entrantId) =>
                                  void run(
                                    () => awardsApi.take(id, award.id, entrantId),
                                    'Ödül geri alınamadı',
                                    `${nameOf(entrantId)}: "${award.title}" geri alındı`,
                                  )
                              : undefined
                          }
                        />
                      ) : (
                        <HoldersNow award={award} rows={board?.rows ?? []} words={words} />
                      )}
                    </div>
                    {editable ? (
                      <div className="flex shrink-0 items-center gap-1">
                        {award.kind === 'manual' ? (
                          <Button
                            className={BUTTON_TEXT}
                            size="sm"
                            variant="outline"
                            aria-label={`${award.title}: ver`}
                            onClick={() => setGiving(award.id)}
                          >
                            Ver…
                          </Button>
                        ) : null}
                        <RowMenu rowName={award.title}>
                          <MenuItem icon={Pencil} onClick={() => setForm({ award })}>
                            Düzenle…
                          </MenuItem>
                          {index > 0 ? (
                            <MenuItem
                              icon={ArrowUp}
                              onClick={() => void move(award, live[index - 1])}
                            >
                              Yukarı taşı
                            </MenuItem>
                          ) : null}
                          {index < live.length - 1 ? (
                            <MenuItem
                              icon={ArrowDown}
                              onClick={() => void move(award, live[index + 1])}
                            >
                              Aşağı taşı
                            </MenuItem>
                          ) : null}
                          {award.published ? (
                            <MenuItem icon={Archive} onClick={() => askArchive(award)}>
                              Arşivle…
                            </MenuItem>
                          ) : (
                            <MenuItem icon={Trash2} destructive onClick={() => askRemove(award)}>
                              Sil…
                            </MenuItem>
                          )}
                        </RowMenu>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Ödül yok</p>
            )}
            {editable && archived.length ? (
              <section aria-label="Arşivdeki ödüller" className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-foreground text-sm font-semibold">
                    Arşivdeki ödüller
                    <span className="text-subtle-foreground ml-1 font-normal tabular-nums">
                      {archived.length}
                    </span>
                  </h3>
                  <button
                    type="button"
                    className="text-skylab-300 text-[13px]/5 hover:underline"
                    aria-expanded={archivedOpen}
                    onClick={() => setArchivedOpen((open) => !open)}
                  >
                    {archivedOpen ? 'Gizle' : 'Göster'}
                  </button>
                </div>
                {archivedOpen ? (
                  <ul className="divide-border-subtle divide-y">
                    {archived.map((award) => (
                      <li key={award.id} className="flex min-h-11 items-center gap-3 py-1 text-sm">
                        <span className="text-foreground min-w-0 flex-1 break-words">
                          {award.title}
                        </span>
                        <Button
                          className={cn('shrink-0', BUTTON_TEXT)}
                          size="sm"
                          variant="outline"
                          aria-label={`${award.title}: geri al`}
                          onClick={() =>
                            void run(
                              () => awardsApi.restore(id, award.id),
                              'Ödül geri alınamadı',
                              `"${award.title}" geri alındı`,
                            )
                          }
                        >
                          <ArchiveRestore aria-hidden />
                          Geri al
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ) : null}
          </ObjectCard>
        </div>
      ) : null}
      {all.length ? (
        <CompetitionAwardCertificates
          competition={competition}
          awards={all}
          rights={certificateRights}
          onStale={onChanged}
        />
      ) : null}
      {editable ? (
        <>
          <AwardDrawer
            competition={competition}
            target={form}
            awards={live}
            words={words}
            onClose={() => setForm(null)}
            onChanged={changed}
            onLateFailure={setError}
          />
          <GiveDrawer
            competitionId={id}
            award={live.find((one) => one.id === giving) ?? null}
            rows={board?.rows ?? []}
            words={words}
            nameOf={nameOf}
            onClose={() => setGiving(null)}
            onChanged={changed}
            onLateFailure={setError}
          />
        </>
      ) : null}
      {dialog}
    </>
  );
}

/** Who has the places of a range in the ranking as it is: everyone who shares one. */
function HoldersNow({
  award,
  rows,
  words,
}: {
  award: Award;
  rows: LeaderboardRow[];
  words: EntrantWords;
}) {
  const holders = holdersNow(award, rows);
  if (!holders) return null;
  return (
    <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
      {holders.length
        ? `Şu an ${holders.length} ${words.one}: ${namedList(
            holders.map((row) => row.displayName),
            words.one,
          )}`
        : 'Şu an alan yok'}
    </p>
  );
}

/** Whom an Award by hand is given to, and who of them the result leaves out. */
function Recipients({
  award,
  board,
  several,
  nameOf,
  onTake,
}: {
  award: Award;
  board: Leaderboard | null;
  /** The competition has several Stages: the result ranks who is in the last. */
  several: boolean;
  nameOf: NameOf;
  /** Left out for who may only read. */
  onTake?: (entrantId: string) => void;
}) {
  if (!award.recipients.length) {
    return <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Henüz kimseye verilmedi</p>;
  }
  return (
    <ul aria-label={`${award.title}: verilenler`} className="divide-border-subtle divide-y">
      {award.recipients.map((entrantId) => {
        const row = board?.rows.find((one) => one.entrantId === entrantId);
        const note = !board
          ? null
          : !row
            ? `${several ? 'son aşamada değil' : 'yarışmadan çıktı'}, sonuca girmez`
            : row.score === null
              ? 'puanı yok, sonuca girmez'
              : null;
        return (
          <li key={entrantId} className="flex min-h-9 items-center gap-3 py-1">
            <span className="text-foreground min-w-0 flex-1 break-words">
              {nameOf(entrantId)}
              {note ? <span className="text-warning"> · {note}</span> : null}
            </span>
            {onTake ? (
              <Button
                className={cn('shrink-0', BUTTON_TEXT)}
                size="sm"
                variant="ghost"
                aria-label={`${nameOf(entrantId)}: "${award.title}" ödülünü geri al`}
                onClick={() => onTake(entrantId)}
              >
                Geri al
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Which Award the drawer is for; null for a new one. */
type AwardTarget = { award: Award | null };

/** The places of `from` and `to` as typed; an empty last one is the first. Null: not places. */
function ranksOf(from: string, to: string): { rankFrom: number; rankTo: number } | null {
  const rank = (text: string) => (/^\d{1,5}$/.test(text.trim()) ? Number(text) : 0);
  const rankFrom = rank(from);
  const rankTo = to.trim() ? rank(to) : rankFrom;
  return rankFrom >= 1 && rankTo >= rankFrom && rankTo <= RANK_MAX ? { rankFrom, rankTo } : null;
}

/** Makes an Award, or corrects one; a refusal loses nothing that was typed. */
function AwardDrawer({
  competition,
  target,
  awards,
  words,
  onClose,
  onChanged,
  onLateFailure,
}: {
  competition: Competition;
  /** Null: closed. */
  target: AwardTarget | null;
  /** Those that count: a new one starts at the first place after them. */
  awards: Award[];
  words: EntrantWords;
  onClose: () => void;
  /** Reads the Awards and the competition again. */
  onChanged: () => Promise<unknown>;
  /** A save that failed after its drawer was closed: said on the page. */
  onLateFailure: (message: string) => void;
}) {
  const notify = useNotify();
  // What the drawer was opened for stays in it while it closes
  const [shown, setShown] = useState<AwardTarget | null>(target);
  const [kind, setKind] = useState<Award['kind']>('rank_range');
  const [title, setTitle] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // The form as it opened: anything else is typed work
  const [opened, setOpened] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // A second press in the same moment, before the button shows as disabled
  const sending = useRef(false);
  // One opening of the drawer: an answer that comes after it changes nothing in the next one
  const opening = useRef(0);
  const noteId = useId();
  useEffect(
    () => () => {
      opening.current += 1;
      sending.current = false;
    },
    [target],
  );
  const award = shown?.award ?? null;
  if (target && target !== shown) {
    const of = target.award;
    const next = Math.max(0, ...awards.map((one) => one.rankTo ?? 0)) + 1;
    const first = of ? String(of.rankFrom ?? '') : next <= RANK_MAX ? String(next) : '';
    const last = of && of.rankTo !== of.rankFrom ? String(of.rankTo ?? '') : '';
    setShown(target);
    setKind(of?.kind ?? 'rank_range');
    setTitle(of?.title ?? '');
    setFrom(first);
    setTo(last);
    setOpened(JSON.stringify([of?.title ?? '', first, last]));
    setError(null);
    setSaving(false);
  }

  async function send() {
    if (sending.current || !shown) return;
    const name = title.trim();
    const ranks = kind === 'manual' ? {} : ranksOf(from, to);
    if (!name || !ranks) {
      setError(name ? RANKS_INVALID : TITLE_REQUIRED);
      return;
    }
    const turn = opening.current;
    const here = () => turn === opening.current;
    const change: AwardChange = { title: name, ...ranks };
    if (award) {
      if (change.title === award.title) delete change.title;
      if (change.rankFrom === award.rankFrom) delete change.rankFrom;
      if (change.rankTo === award.rankTo) delete change.rankTo;
      if (!Object.keys(change).length) {
        onClose();
        return;
      }
    }
    sending.current = true;
    setSaving(true);
    setError(null);
    try {
      if (award) await awardsApi.update(competition.id, award.id, change);
      else await awardsApi.create(competition.id, { title: name, kind, ...ranks });
      notify.success(award ? `"${name}" kaydedildi` : `"${name}" eklendi`);
      if (here()) onClose();
      void onChanged();
    } catch (err) {
      // What core has now first, then why
      await onChanged();
      const why = awardProblem(err, 'Ödül kaydedilemedi');
      if (here()) setError(why);
      else onLateFailure(`${name}: ${why}`);
    } finally {
      if (here()) {
        sending.current = false;
        setSaving(false);
      }
    }
  }

  const version = competition.latestResult?.version;
  return (
    <Drawer
      open={target !== null}
      onClose={onClose}
      title={award ? `${award.title}: düzenle` : 'Ödül ekle'}
      dirty={!saving && JSON.stringify([title, from, to]) !== opened}
    >
      <form
        className="space-y-3"
        noValidate
        onSubmit={(submit: FormEvent) => {
          submit.preventDefault();
          void send();
        }}
      >
        <label className="block space-y-1">
          <FieldLabel>Ödülün adı</FieldLabel>
          <Field
            value={title}
            maxLength={TITLE_MAX}
            aria-invalid={error === TITLE_REQUIRED}
            onChange={(typed) => setTitle(typed.target.value)}
          />
        </label>
        {award ? null : (
          <FilterPills
            aria-label="Kime verilir"
            value={kind}
            onValueChange={(value) => setKind(value as Award['kind'])}
            options={[
              { value: 'rank_range', label: 'Dereceye göre' },
              { value: 'manual', label: 'Elle' },
            ]}
          />
        )}
        {kind === 'manual' ? (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
            Kime verileceğini listeden seçersin. Puanı olmayan {words.one} sonuca girmez, ödülü de
            ilan edilmez.
          </p>
        ) : (
          <div className="space-y-1">
            <div className="flex gap-3">
              {(
                [
                  ['İlk derece', from, setFrom],
                  ['Son derece', to, setTo],
                ] as const
              ).map(([label, value, set]) => (
                <label key={label} className="flex flex-col items-start gap-1">
                  <FieldLabel>{label}</FieldLabel>
                  <Field
                    inputMode="numeric"
                    maxLength={5}
                    aria-describedby={noteId}
                    aria-invalid={error === RANKS_INVALID}
                    className="w-24 tabular-nums"
                    value={value}
                    onChange={(typed) => set(typed.target.value)}
                  />
                </label>
              ))}
            </div>
            <p id={noteId} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
              Tek derece için sonu boş bırak. Dereceyi paylaşan herkes ödülü alır; adet sınırı yok.
            </p>
          </div>
        )}
        {award?.published && version ? (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            İlan edilen sürüm {version} değişmez; yeni sürüm ilan edilince güncellenir.
          </p>
        ) : null}
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        <SaveButton focusableWhenDisabled disabled={saving}>
          {saving ? 'Kaydediliyor…' : 'Kaydet'}
        </SaveButton>
      </form>
    </Drawer>
  );
}

/** Gives an Award by hand to one entrant after another. */
function GiveDrawer({
  competitionId,
  award,
  rows,
  words,
  nameOf,
  onClose,
  onChanged,
  onLateFailure,
}: {
  competitionId: string;
  /** Null: closed. */
  award: Award | null;
  /** The ranking: only who is in it is given an Award. */
  rows: LeaderboardRow[];
  words: EntrantWords;
  nameOf: NameOf;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
  /** A write that failed after its drawer was closed: said on the page. */
  onLateFailure: (message: string) => void;
}) {
  const notify = useNotify();
  // What the drawer was opened for stays in it while it closes
  const [shown, setShown] = useState<Award | null>(award);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [giving, setGiving] = useState<string | null>(null);
  const opening = useRef(0);
  const list = useRef<HTMLElement>(null);
  const openId = award?.id ?? null;
  useEffect(
    () => () => {
      opening.current += 1;
    },
    [openId],
  );
  if (award && award !== shown) {
    if (award.id !== shown?.id) setQuery('');
    setShown(award);
  }
  useEffect(() => {
    if (openId) return;
    setQuery('');
    setError(null);
    setGiving(null);
  }, [openId]);

  const given = shown?.recipients ?? [];
  const free = rows.filter((row) => !given.includes(row.entrantId));
  const typed = query.trim().toLocaleLowerCase('tr-TR');
  const found = free.filter((row) =>
    [row.displayName, ...(row.members ?? []).map((one) => one.displayName)].some((name) =>
      name.toLocaleLowerCase('tr-TR').includes(typed),
    ),
  );

  async function give(row: LeaderboardRow) {
    if (giving || !shown) return;
    const turn = opening.current;
    const here = () => turn === opening.current;
    setGiving(row.entrantId);
    setError(null);
    try {
      await awardsApi.give(competitionId, shown.id, row.entrantId);
      notify.success(`${row.displayName}: "${shown.title}" verildi`);
      // Their row goes away with its button
      if (here()) list.current?.focus();
      await onChanged();
    } catch (err) {
      await onChanged();
      const why = `${row.displayName}: ${awardProblem(err, 'Ödül verilemedi')}`;
      if (here()) setError(why);
      else onLateFailure(why);
    } finally {
      if (here()) setGiving(null);
    }
  }

  return (
    <Drawer open={award !== null} onClose={onClose} title={`${shown?.title ?? 'Ödül'}: ver`}>
      {given.length ? (
        <p className="text-secondary-foreground text-sm break-words">
          Verildi: {given.map(nameOf).join(', ')}
        </p>
      ) : null}
      <Field
        type="search"
        aria-label={`${words.title} ara`}
        placeholder="Ad"
        value={query}
        onChange={(change) => setQuery(change.target.value)}
      />
      {error ? <DrawerProblem>{error}</DrawerProblem> : null}
      <section ref={list} tabIndex={-1} aria-label={words.title} className="outline-hidden">
        {found.length ? (
          <ul className="border-border-subtle divide-border-subtle divide-y rounded-lg border">
            {found.map((row) => (
              <li key={row.entrantId} className="flex min-h-11 items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 text-sm break-words">
                  <span className="text-foreground block">{row.displayName}</span>
                  <MemberNames members={row.members} />
                  <span className={cn('text-subtle-foreground block', TEXT_SECONDARY)}>
                    {row.score === null
                      ? 'Puanı yok, sonuca girmez'
                      : `${row.rank}. sırada · ${formatPoints(row.score)} puan`}
                  </span>
                </span>
                <Button
                  className={cn('shrink-0', BUTTON_TEXT)}
                  size="sm"
                  variant="outline"
                  focusableWhenDisabled
                  disabled={giving !== null}
                  aria-label={`${row.displayName}: ver`}
                  onClick={() => void give(row)}
                >
                  {giving === row.entrantId ? 'Veriliyor…' : 'Ver'}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
            {free.length
              ? 'Bu adda kimse yok'
              : rows.length
                ? 'Verilecek kimse kalmadı'
                : 'Sıralamada kimse yok'}
          </p>
        )}
      </section>
    </Drawer>
  );
}
