'use client';

import { Badge, Button, Radio, RadioGroup, cn } from '@skylab-kulubu/skylcn-ui';
import { ArrowLeft, Download } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { TextArea } from '@/components/chrome/TextArea';
import { unanswered } from '@/components/scheduling/CompetitionResults';
import { sizeNote } from '@/components/scheduling/CompetitionTeams';
import { ProblemError } from '@/lib/api/core';
import { competitionsApi, type Competition, type TeamImport } from '@/lib/api/competitions';
import { saveBlob } from '@/lib/api/exports';
import { decodeImportFile, importFileIssue } from '@/lib/attendee-import';
import { coreProblemMessage } from '@/lib/core-problems';
import { TEAM_LIST_SAMPLE, listLine, memberCount, teamRowProblem } from '@/lib/team-import';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** core's reason for a refused list, with the codes the panel can say better. */
function importProblem(err: unknown): string {
  if (unanswered(err)) return 'Yanıt gelmedi; takımlar eklenmiş olabilir. Liste yeniden denendi.';
  if (err instanceof ProblemError) {
    if (err.code === 'team_import_refused' || err.code === 'ticket_taken')
      return 'Bu arada değişen satırlar var; hiçbir takım eklenmedi.';
    if (err.code === 'team_name_taken')
      return 'Bu arada aynı adda bir takım eklenmiş; hiçbir takım eklenmedi.';
    if (err.code === 'entrant_mode')
      return 'Yarışmanın katılım biçimi değişmiş; artık takım eklenmiyor.';
    if (err.code === 'competition_status') return 'Yarışmanın durumu buna izin vermiyor.';
  }
  return coreProblemMessage(err, 'Takımlar eklenemedi');
}

/**
 * Makes teams of a CSV file or pasted rows: core tries the list first and writes nothing, then
 * writes all of it or none. The same list again finds its teams there, so it makes no second one.
 * The list goes to core alone and is kept nowhere.
 */
export function TeamImportDrawer({
  competition,
  open,
  onClose,
  onChanged,
  onLateFailure,
}: {
  competition: Competition;
  open: boolean;
  onClose: () => void;
  /** Reads the ranking and the entrants again. */
  onChanged: () => Promise<unknown>;
  /** A save that failed after its drawer was closed: said on the page. */
  onLateFailure: (message: string) => void;
}) {
  const notify = useNotify();
  const hintId = useId();
  const [source, setSource] = useState<'paste' | 'file'>('paste');
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [found, setFound] = useState<TeamImport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // A second press in the same moment, before the button shows as disabled
  const sending = useRef(false);
  // One opening of the drawer: an answer that comes after it changes nothing in the next one
  const opening = useRef(0);
  useEffect(() => {
    setSource('paste');
    setText('');
    setFileName('');
    setFound(null);
    setError(null);
    setPending(false);
    return () => {
      opening.current += 1;
      sending.current = false;
    };
  }, [open]);

  // Back from the preview, whose buttons are gone: the keyboard goes on in the list
  const entry = useRef<HTMLDivElement>(null);
  const returning = useRef(false);
  useEffect(() => {
    if (found || !returning.current) return;
    returning.current = false;
    entry.current?.querySelector<HTMLElement>('textarea, input')?.focus();
  }, [found]);

  async function pick(file: File | undefined) {
    setError(null);
    setText('');
    setFileName('');
    if (!file) return;
    const issue = importFileIssue(file);
    if (issue) {
      setError(issue);
      return;
    }
    try {
      setText(decodeImportFile(await file.arrayBuffer()));
      setFileName(file.name);
    } catch {
      setError('Dosya okunamadı.');
    }
  }

  /** One request at a time; what comes after the drawer was left is told by `here`. */
  async function run(work: (here: () => boolean) => Promise<void>) {
    if (sending.current) return;
    const turn = opening.current;
    const here = () => turn === opening.current;
    sending.current = true;
    setPending(true);
    setError(null);
    try {
      await work(here);
    } finally {
      if (here()) {
        sending.current = false;
        setPending(false);
      }
    }
  }

  const tryList = () =>
    run(async (here) => {
      try {
        const answer = await competitionsApi.importTeams(competition.id, text, { dryRun: true });
        if (here()) setFound(answer);
      } catch (err) {
        if (here()) setError(coreProblemMessage(err, 'Liste okunamadı'));
      }
    });

  const write = () =>
    run(async (here) => {
      try {
        const { teams } = await competitionsApi.importTeams(competition.id, text, {
          dryRun: false,
        });
        notify.success(`${teams.length} takım eklendi`);
        if (here()) onClose();
        void onChanged();
      } catch (err) {
        const why = importProblem(err);
        // What the list would do now first, then why: another organizer, or this very write
        const [now] = await Promise.all([
          here()
            ? competitionsApi.importTeams(competition.id, text, { dryRun: true }).catch(() => null)
            : null,
          onChanged(),
        ]);
        if (!here()) {
          onLateFailure(`Listeden takım: ${why}`);
          return;
        }
        if (now) setFound(now);
        setError(why);
      }
    });

  const writable = found !== null && found.errors.length === 0 && found.teams.length > 0;
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Listeden takım ekle"
      dirty={!pending && Boolean(text.trim())}
    >
      {error ? <DrawerProblem>{error}</DrawerProblem> : null}
      {found ? (
        <>
          <ImportPreview found={found} text={text} competition={competition} />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              className={BUTTON_TEXT}
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => {
                returning.current = true;
                setError(null);
                setFound(null);
              }}
            >
              <ArrowLeft aria-hidden />
              Listeye dön
            </Button>
            {writable ? (
              <SaveButton
                type="button"
                focusableWhenDisabled
                disabled={pending}
                onClick={() => void write()}
              >
                {pending ? 'Ekleniyor…' : `${found.teams.length} takımı ekle`}
              </SaveButton>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            Her satır bir üye: takımın adı ve üyenin e-postası. Hesabı olanın kendi ya da okul
            adresi, misafirin kayıtta yazdığı adres geçer. Aynı adı taşıyan satırlar tek takım olur.
            En çok 1000 satır.
          </p>
          <Button
            className={cn('self-start', BUTTON_TEXT)}
            size="sm"
            variant="outline"
            onClick={() =>
              saveBlob(
                new Blob([TEAM_LIST_SAMPLE], { type: 'text/csv;charset=utf-8' }),
                'takimlar-ornek.csv',
              )
            }
          >
            <Download aria-hidden />
            Örnek dosyayı indir
          </Button>
          <RadioGroup
            aria-label="Listenin kaynağı"
            value={source}
            onValueChange={(value: unknown) => {
              setSource(value === 'file' ? 'file' : 'paste');
              setText('');
              setFileName('');
              setError(null);
            }}
          >
            <Radio value="paste" label="Yapıştır" />
            <Radio value="file" label="CSV dosyası" />
          </RadioGroup>
          <div ref={entry} className="space-y-1">
            {source === 'paste' ? (
              <label className="block space-y-1">
                <FieldLabel>Liste</FieldLabel>
                <TextArea
                  rows={8}
                  value={text}
                  onChange={(typed) => setText(typed.target.value)}
                  placeholder={'Takım;E-posta\nKediler;ada@example.com'}
                  spellCheck={false}
                  aria-describedby={hintId}
                  className="font-mono text-[13px]"
                />
              </label>
            ) : (
              <label className="block space-y-1">
                <FieldLabel>CSV dosyası</FieldLabel>
                <input
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/plain"
                  aria-describedby={hintId}
                  // The same file, corrected under its name, is no change to a field that still has it
                  onClick={({ currentTarget }) => {
                    currentTarget.value = '';
                  }}
                  onChange={(change) => void pick(change.target.files?.[0])}
                  className="file:bg-skylab-700 file:text-foreground block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:px-3 file:py-1.5 file:text-sm"
                />
              </label>
            )}
            <p id={hintId} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
              {source === 'paste'
                ? 'Hesap tablosundan sütun başlıklarıyla kopyala.'
                : fileName
                  ? `${fileName} okundu.`
                  : 'En çok 2 MB. Excel: Farklı kaydet → CSV UTF-8.'}
            </p>
          </div>
          <SaveButton
            type="button"
            className="self-start"
            focusableWhenDisabled
            disabled={pending || !text.trim()}
            onClick={() => void tryList()}
          >
            {pending ? 'Okunuyor…' : 'Önizle'}
          </SaveButton>
        </>
      )}
    </Drawer>
  );
}

/** What the list would make, and the rows that stop it, each as the reader wrote it. */
function ImportPreview({
  found,
  text,
  competition,
}: {
  found: TeamImport;
  text: string;
  competition: Competition;
}) {
  // A screen reader says the preview and the keyboard goes on from it
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    top.current?.focus();
  }, [found]);
  const { teams, errors } = found;
  return (
    <>
      <div ref={top} tabIndex={-1} className="space-y-2 outline-hidden">
        <h3 className="text-foreground text-sm font-semibold">Önizleme</h3>
        <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          {errors.length
            ? 'Hatalı satır varken hiçbir takım eklenmez. Listeyi düzelt, yeniden önizle.'
            : 'Henüz hiçbir takım eklenmedi.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {teams.length ? (
            <Badge tone={errors.length ? 'neutral' : 'success'}>
              {errors.length ? 'Hatasız' : 'Eklenecek'} {teams.length} takım, {memberCount(found)}{' '}
              kişi
            </Badge>
          ) : null}
          {errors.length ? <Badge tone="danger">Hatalı {errors.length} satır</Badge> : null}
        </div>
      </div>
      {errors.length ? (
        <ul
          aria-label="Hatalı satırlar"
          className="divide-border-subtle border-border-subtle divide-y rounded-lg border"
        >
          {errors.map((row) => (
            <li key={row.line} className="px-3 py-2 text-sm break-words">
              <p className="text-foreground">
                Satır {row.line}: {teamRowProblem(row)}
              </p>
              <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                {listLine(text, row.line)}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
      {teams.length ? (
        <ul
          aria-label="Takımlar"
          className="divide-border-subtle border-border-subtle divide-y rounded-lg border"
        >
          {teams.map((team) => {
            // With bad rows out a team is not all here yet
            const size = errors.length ? null : sizeNote(team.members.length, competition);
            return (
              <li key={team.teamName} className="px-3 py-2 text-sm break-words">
                <p className="text-foreground">{team.teamName}</p>
                <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
                  {team.members.map((one) => one.displayName).join(', ')}
                </p>
                {size ? (
                  <p className={cn('text-warning', TEXT_SECONDARY)}>
                    {team.members.length} kişi, {size}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}
