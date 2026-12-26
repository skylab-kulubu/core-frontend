'use client';

import {
  Button,
  Checkbox,
  FileUpload,
  IconButton,
  Notice,
  cn,
  type FileUploadItem,
} from '@skylab-kulubu/skylcn-ui';
import { Plus, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { DatePicker } from '@/components/forms/DatePicker';
import { SavedNow, unanswered, useDrawerSave } from '@/components/scheduling/CompetitionScoring';
import type { Stage } from '@/lib/api/competition-questions';
import {
  submissionsApi,
  type StageSubmission,
  type SubmissionSettings,
} from '@/lib/api/competition-submissions';
import { mediaApi } from '@/lib/api/media';
import { when } from '@/lib/competition-scoring';
import {
  FILES_MAX,
  FILE_MIB_MAX,
  FILE_TYPES,
  LINKS_MAX,
  LINK_MAX,
  acceptOf,
  fileRefusal,
  newerVersion,
  passed,
  submissionProblem,
  typeNames,
  validLink,
  type SubmissionRow,
} from '@/lib/competition-submissions';
import { coreProblemMessage } from '@/lib/core-problems';
import { toDatetimeLocal, toRfc3339 } from '@/lib/datetime-local';
import { startAt } from '@/lib/ui/start-at';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

type Upload = FileUploadItem & { mediaId?: string; file?: File };

let uploads = 0;

/** Sent before, and its answer lost: core answers it with the version there is. */
const holds = (one: StageSubmission, links: string[], files: string[]) =>
  one.submittedAs === 'organizer' &&
  JSON.stringify([one.links, one.files.map(({ mediaId }) => mediaId)]) ===
    JSON.stringify([links, files]);

/**
 * An organizer's next version for an Entrant, started from the last one: its files go on, and what
 * is new is uploaded one after another before it is sent. What the Entrant sends meanwhile is not
 * written over: it is said, and this one is not sent.
 */
export function SendForm({
  place: { competitionId, stageId },
  row: { entrantId, name },
  last,
  settings,
  onTyped,
  onCancel,
  onSent,
  onChanged,
}: {
  place: { competitionId: string; stageId: string };
  row: SubmissionRow;
  /** Their newest version, as just read; null for none. */
  last: StageSubmission | null;
  settings: SubmissionSettings;
  onTyped: (typed: boolean) => void;
  /** Back to what they handed in. */
  onCancel: () => void;
  onSent: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const [files, setFiles] = useState<Upload[]>(() =>
    (settings.acceptsFiles ? (last?.files ?? []) : [])
      .filter(({ scan }) => scan !== 'rejected')
      .map((file) => ({
        id: file.mediaId,
        mediaId: file.mediaId,
        name: file.name,
        size: file.size,
        status: file.scan === 'pending' ? 'scanning' : 'ready',
      })),
  );
  const [links, setLinks] = useState(() =>
    settings.acceptsLinks && last?.links.length ? last.links : [''],
  );
  const { saving, error, setError, save } = useDrawerSave(entrantId);
  const [newer, setNewer] = useState<number | null>(null);
  const start = useRef({ files, links });
  const dirty = files !== start.current.files || links !== start.current.links;
  useEffect(() => {
    onTyped(dirty);
    return () => onTyped(false);
  }, [dirty, onTyped]);
  const form = useRef<HTMLFormElement>(null);
  // It takes the place of what the button that opened it was in
  useEffect(() => startAt(form.current), []);
  // A file taken away while it goes up is not put back by its answer
  const patch = (id: string, change: Partial<Upload>) =>
    setFiles((list) => list.map((one) => (one.id === id ? { ...one, ...change } : one)));

  async function upload(id: string, file: File) {
    patch(id, { status: 'uploading', error: undefined });
    try {
      const { id: mediaId, status } = await mediaApi.upload(file, 'competition_submission');
      patch(id, { status: status === 'scanning' ? 'scanning' : 'ready', mediaId });
    } catch (err) {
      patch(id, { status: 'error', error: coreProblemMessage(err, 'Yüklenemedi') });
    }
  }

  async function add(picked: File[]) {
    const room = Math.max(0, settings.maxFiles - files.length);
    setError(picked.length > room ? `En çok ${settings.maxFiles} dosya alınıyor.` : null);
    const added = picked.slice(0, room).map((file): Upload & { file?: File } => {
      const refusal = fileRefusal(file, settings);
      return {
        id: `yeni-${++uploads}`,
        name: file.name,
        size: file.size,
        ...(refusal ? { status: 'error', error: refusal } : { status: 'uploading', file }),
      };
    });
    setFiles((list) => [...list, ...added]);
    for (const { id, file } of added) if (file) await upload(id, file);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const typed = links.map((link) => link.trim()).filter(Boolean);
    const problem = files.some(({ status }) => status === 'uploading')
      ? 'Dosyaların yüklenmesi bitsin.'
      : files.some(({ status }) => status === 'error')
        ? 'Yüklenemeyen dosyayı kaldır ya da yeniden dene.'
        : files.length > settings.maxFiles
          ? `En çok ${settings.maxFiles} dosya alınıyor.`
          : typed.some((link) => !validLink(link))
            ? 'Bağlantı https:// ile başlamalı, boşluk içermemeli.'
            : !typed.length && !files.length
              ? 'Bağlantı ya da dosya ekle.'
              : null;
    if (problem) {
      setError(problem);
      return;
    }
    const media = files.flatMap(({ mediaId }) => mediaId ?? []);
    const basedOnVersion = last?.version ?? 0;
    let came: number | null = null;
    const done = await save(
      async () => {
        try {
          const [now] = await submissionsApi.versions(competitionId, stageId, entrantId);
          if (now && now.version !== basedOnVersion && !holds(now, typed, media)) {
            came = now.version;
            throw new Error('a newer version came');
          }
          await submissionsApi.send(competitionId, stageId, {
            entrantId,
            links: typed,
            files: media,
            basedOnVersion,
          });
        } finally {
          await onChanged();
        }
        notify.success(`${name}: adına teslim edildi`);
      },
      {
        failed: `${name}: adına teslim edilemedi`,
        why: (err) => {
          came ??= newerVersion(err);
          if (came !== null) return `${came}. sürüm geldi; bu teslim gönderilmedi.`;
          return unanswered(err)
            ? 'Yanıt gelmedi. Yeniden dene; aynı teslim iki kez yazılmaz.'
            : submissionProblem(err, 'Teslim edilemedi');
        },
      },
    );
    setNewer(came);
    if (done) onSent();
  }

  return (
    <form
      ref={form}
      tabIndex={-1}
      aria-label={`${name}: adına teslim`}
      className="space-y-4 outline-hidden"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
        {[
          last ? `${last.version + 1}. sürüm olur; kararı sıfırdan verilir.` : null,
          passed(settings.closesAt, new Date()) ? 'Son teslim geçti; geç diye işaretlenir.' : null,
          'Yarışmacı, düzenleyicinin gönderdiğini görür.',
        ]
          .filter(Boolean)
          .join(' ')}
      </p>
      {settings.acceptsFiles ? (
        <div className="space-y-1">
          <FieldLabel>Dosyalar</FieldLabel>
          <FileUpload
            files={files}
            multiple
            maxFiles={settings.maxFiles}
            accept={acceptOf(settings)}
            aria-label="Dosya yükle"
            rules={`${typeNames(settings)}; en çok ${settings.maxFiles} dosya, her biri ${settings.maxFileMib} MB`}
            onFiles={(picked) => void add(picked)}
            onRemove={(id) => setFiles((list) => list.filter((one) => one.id !== id))}
            onRetry={(id) => {
              const file = files.find((one) => one.id === id)?.file;
              if (file) void upload(id, file);
            }}
          />
        </div>
      ) : null}
      {settings.acceptsLinks ? (
        <div className="space-y-2">
          <FieldLabel>Bağlantılar</FieldLabel>
          {links.map((link, at) => (
            <div key={at} className="flex items-center gap-2">
              <Field
                type="url"
                inputMode="url"
                maxLength={LINK_MAX}
                placeholder="https://"
                aria-label={`Bağlantı ${at + 1}`}
                value={link}
                onChange={(change) =>
                  setLinks(links.map((one, i) => (i === at ? change.target.value : one)))
                }
              />
              {links.length > 1 ? (
                <IconButton
                  icon={X}
                  size="icon-sm"
                  variant="ghost"
                  label={`Bağlantı ${at + 1}: kaldır`}
                  onClick={() => setLinks(links.filter((_, i) => i !== at))}
                />
              ) : null}
            </div>
          ))}
          {links.length < LINKS_MAX ? (
            <Button
              size="sm"
              variant="ghost"
              className={cn('-ml-2', BUTTON_TEXT)}
              onClick={() => setLinks([...links, ''])}
            >
              <Plus aria-hidden />
              Bağlantı ekle
            </Button>
          ) : null}
        </div>
      ) : null}
      {newer !== null ? (
        <Notice
          tone="warning"
          title={`${newer}. sürüm geldi`}
          action={
            <Button size="sm" variant="outline" className={BUTTON_TEXT} onClick={onCancel}>
              Son sürüme bak
            </Button>
          }
        >
          Bu teslim gönderilmedi.
        </Notice>
      ) : error ? (
        <DrawerProblem>{error}</DrawerProblem>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <SaveButton focusableWhenDisabled disabled={saving || newer !== null}>
          {saving ? 'Gönderiliyor…' : 'Adına teslim et'}
        </SaveButton>
        <Button className={BUTTON_TEXT} variant="outline" onClick={onCancel}>
          Vazgeç
        </Button>
      </div>
    </form>
  );
}

type Draft = {
  opensAt: string;
  closesAt: string;
  acceptsLinks: boolean;
  acceptsFiles: boolean;
  maxFiles: string;
  maxFileMib: string;
  fileTypes: string[];
};

/** The settings as they are typed; of a Stage that takes nothing yet, ones to start from. */
const draftOf = (settings: SubmissionSettings | null, stage: Stage): Draft => ({
  opensAt: toDatetimeLocal(settings?.opensAt),
  closesAt: toDatetimeLocal(settings ? settings.closesAt : stage.endsAt),
  acceptsLinks: settings?.acceptsLinks ?? true,
  acceptsFiles: settings?.acceptsFiles ?? true,
  // A Stage without files keeps the least core takes: nothing somebody chose
  maxFiles: String(settings?.acceptsFiles ? settings.maxFiles : 3),
  maxFileMib: String(settings?.acceptsFiles ? settings.maxFileMib : FILE_MIB_MAX),
  fileTypes: settings?.acceptsFiles ? settings.fileTypes : FILE_TYPES.map(({ type }) => type),
});

const same = (a: Draft[keyof Draft], b: Draft[keyof Draft]) =>
  JSON.stringify(a) === JSON.stringify(b);

const within = (text: string, max: number) => {
  const number = /^\d+$/.test(text.trim()) ? Number(text) : 0;
  return number >= 1 && number <= max ? number : null;
};

const onOff = (on: boolean) => (on ? 'alınıyor' : 'alınmıyor');

function Tick({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="text-foreground flex min-h-6 items-center gap-2 text-sm">
      <Checkbox checked={checked} onCheckedChange={(next) => onChange(next === true)} />
      {children}
    </label>
  );
}

/** What a Stage takes from its Entrants, and until when. */
export function SubmissionSettingsDrawer({
  competitionId,
  stage,
  settings,
  open,
  onClose,
  onChanged,
}: {
  competitionId: string;
  stage: Stage;
  /** Null while the Stage takes nothing. */
  settings: SubmissionSettings | null;
  open: boolean;
  onClose: () => void;
  /** Reads the settings again. */
  onChanged: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const notes = useId();
  const saved = draftOf(settings, stage);
  // Only what was typed: a field left alone takes what somebody else has saved since
  const [typed, setTyped] = useState<Partial<Draft>>({});
  const [base, setBase] = useState(saved);
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) {
      setTyped({});
      setBase(saved);
    }
  }
  const { saving, error, setError, save } = useDrawerSave(open);
  const now = { ...saved, ...typed };
  const dirty = (Object.keys(typed) as Array<keyof Draft>).some(
    (field) => !same(now[field], saved[field]),
  );
  const set = (change: Partial<Draft>) => {
    setTyped((before) => ({ ...before, ...change }));
    setError(null);
  };
  /** What somebody else has saved in a field typed here too. */
  const theirs = (field: keyof Draft, text: string) =>
    typed[field] !== undefined &&
    !same(saved[field], base[field]) &&
    !same(now[field], saved[field]) ? (
      <SavedNow id={`${notes}-${field}`} text={text} />
    ) : null;

  const closesAt = toRfc3339(now.closesAt);
  const opensAt = toRfc3339(now.opensAt) ?? null;
  const today = new Date();
  const shut = closesAt !== undefined && passed(closesAt, today);
  const reopens =
    settings !== null && closesAt !== undefined && !shut && passed(settings.closesAt, today);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (settings && !dirty) {
      onClose();
      return;
    }
    const maxFiles = within(now.maxFiles, FILES_MAX);
    const maxFileMib = within(now.maxFileMib, FILE_MIB_MAX);
    const problem = !closesAt
      ? 'Son teslim zamanını yaz.'
      : opensAt && Date.parse(opensAt) >= Date.parse(closesAt)
        ? 'Son teslim, başlangıçtan sonra olmalı.'
        : !now.acceptsLinks && !now.acceptsFiles
          ? 'Bağlantı ya da dosya seç.'
          : now.acceptsFiles && maxFiles === null
            ? `Dosya sayısını 1 ile ${FILES_MAX} arasında yaz.`
            : now.acceptsFiles && maxFileMib === null
              ? `Dosya boyutunu 1 ile ${FILE_MIB_MAX} MB arasında yaz.`
              : now.acceptsFiles && !now.fileTypes.length
                ? 'En az bir dosya türü seç.'
                : null;
    if (problem || !closesAt) {
      setError(problem);
      return;
    }
    const files = now.acceptsFiles;
    const done = await save(
      async () => {
        try {
          await submissionsApi.setSettings(competitionId, stage.id, {
            opensAt,
            closesAt,
            acceptsLinks: now.acceptsLinks,
            acceptsFiles: files,
            maxFiles: (files && maxFiles) || 1,
            maxFileMib: (files && maxFileMib) || 1,
            fileTypes: files ? now.fileTypes : [],
            basedOn: settings?.updatedAt ?? null,
          });
        } finally {
          await onChanged();
        }
        notify.success('Teslim ayarı kaydedildi');
      },
      {
        failed: 'Teslim ayarı kaydedilemedi',
        why: (err) =>
          unanswered(err)
            ? 'Yanıt gelmedi; ayar kaydedilmiş olabilir. Yeniden kaydedebilirsin.'
            : submissionProblem(err, 'Teslim ayarı kaydedilemedi'),
      },
    );
    if (done) onClose();
  }

  return (
    <Drawer open={open} onClose={onClose} title="Teslim ayarı" dirty={!saving && dirty}>
      <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
        <div className="space-y-1">
          <DatePicker
            label="Son teslim"
            aria-describedby={shut || reopens ? `${notes}-close` : undefined}
            value={now.closesAt}
            onChange={(value) => set({ closesAt: value })}
          />
          {shut || reopens ? (
            <p id={`${notes}-close`} className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
              {shut
                ? 'Bu zaman geçti: yarışmacılar teslim gönderemez.'
                : 'Teslim yeniden açılır: yarışmacılar yeni sürüm gönderebilir.'}
            </p>
          ) : null}
          {theirs('closesAt', settings ? when(settings.closesAt) : 'yok')}
        </div>
        <div className="space-y-1">
          <DatePicker
            label="Başlangıç (isteğe bağlı)"
            value={now.opensAt}
            onChange={(value) => set({ opensAt: value })}
          />
          {theirs('opensAt', settings?.opensAt ? when(settings.opensAt) : 'yok')}
        </div>
        <fieldset className="space-y-2">
          <legend>
            <FieldLabel>Ne teslim edilir</FieldLabel>
          </legend>
          <Tick checked={now.acceptsLinks} onChange={(on) => set({ acceptsLinks: on })}>
            Bağlantı
          </Tick>
          {theirs('acceptsLinks', `bağlantı ${onOff(saved.acceptsLinks)}`)}
          <Tick checked={now.acceptsFiles} onChange={(on) => set({ acceptsFiles: on })}>
            Dosya
          </Tick>
          {theirs('acceptsFiles', `dosya ${onOff(saved.acceptsFiles)}`)}
        </fieldset>
        {now.acceptsFiles ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block space-y-1">
                  <FieldLabel>En çok dosya</FieldLabel>
                  <Field
                    inputMode="numeric"
                    maxLength={3}
                    value={now.maxFiles}
                    onChange={(change) => set({ maxFiles: change.target.value })}
                  />
                </label>
                {theirs('maxFiles', saved.maxFiles)}
              </div>
              <div className="space-y-1">
                <label className="block space-y-1">
                  <FieldLabel>Dosya başına MB</FieldLabel>
                  <Field
                    inputMode="numeric"
                    maxLength={3}
                    value={now.maxFileMib}
                    onChange={(change) => set({ maxFileMib: change.target.value })}
                  />
                </label>
                {theirs('maxFileMib', `${saved.maxFileMib} MB`)}
              </div>
            </div>
            <fieldset className="space-y-2">
              <legend>
                <FieldLabel>Dosya türleri</FieldLabel>
              </legend>
              <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                {FILE_TYPES.map(({ type, label }) => (
                  <Tick
                    key={type}
                    checked={now.fileTypes.includes(type)}
                    onChange={(on) =>
                      set({
                        fileTypes: on
                          ? [...now.fileTypes, type]
                          : now.fileTypes.filter((one) => one !== type),
                      })
                    }
                  >
                    {label}
                  </Tick>
                ))}
              </div>
              {theirs('fileTypes', typeNames(saved))}
            </fieldset>
          </>
        ) : null}
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        <SaveButton focusableWhenDisabled disabled={saving}>
          {saving ? 'Kaydediliyor…' : 'Kaydet'}
        </SaveButton>
      </form>
    </Drawer>
  );
}
