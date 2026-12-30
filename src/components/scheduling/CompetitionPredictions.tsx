'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { SlidersHorizontal, Upload } from 'lucide-react';
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { StatusChip } from '@/components/chrome/StatusChip';
import { ReadFailure, useReadOf, type Read } from '@/components/scheduling/CompetitionAdjustments';
import {
  FilePick,
  MoreRows,
  Sample,
  type Picked,
} from '@/components/scheduling/CompetitionImportDrawer';
import { unanswered, useDrawerSave } from '@/components/scheduling/CompetitionScoring';
import {
  KEY_MAX_BYTES,
  predictionsApi,
  type MetricKey,
  type Prediction,
  type StageKey,
} from '@/lib/api/competition-predictions';
import type { Stage, Strategy } from '@/lib/api/competition-questions';
import { formatPoints, type Competition, type LeaderboardRow } from '@/lib/api/competitions';
import {
  KEPT_NOTE,
  KEY_CLOSED,
  PRIVATE_SCORES_CLOSED,
  closesPrivateScores,
  failureText,
  isError,
  keyProblem,
  keyText,
  predictionRules,
} from '@/lib/competition-predictions';
import { scoringSummary, when } from '@/lib/competition-scoring';
import { coreProblemMessage } from '@/lib/core-problems';
import { heldText } from '@/lib/result-import';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const Note = ({ children }: { children: string }) => (
  <p className={cn('text-secondary-foreground break-words', TEXT_SECONDARY)}>{children}</p>
);

/** Whether the Stage takes predictions as far as its answer key goes, and what is known of it. */
function KeyState({ found }: { found: MetricKey | null }) {
  const [kind, label, note] = !found
    ? (['pending', 'Anahtar yok', 'Yüklenene kadar tahmin alınmaz.'] as const)
    : !found.ready
      ? ([
          'pending',
          'Anahtarı yeniden yükle',
          'Ölçüt değişti; yeniden yüklenene kadar tahmin alınmaz.',
        ] as const)
      : (['active', 'Anahtar ayarlandı', `${when(found.updatedAt)} yüklendi`] as const);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <StatusChip kind={kind} label={label} />
        <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>{note}</span>
      </div>
      {found ? <Note>{keyText(found)}</Note> : null}
      {found?.locked ? <Note>{KEPT_NOTE}</Note> : null}
    </>
  );
}

/**
 * The answer key of a Stage scored by files of predictions, with the rules it is scored by. Drawn
 * only where core takes predictions and tells the reader.
 */
export function AnswerKeyCard({
  competition,
  stage,
  strategies,
  answerKey,
  competes,
  editable,
  onScoring,
  onChanged,
}: {
  competition: Competition;
  stage: Stage;
  strategies: Strategy[];
  answerKey: Read<StageKey | null>;
  /** The reader competes: core takes the key from another organizer alone. */
  competes: boolean;
  editable: boolean;
  /** Opens the settings of the scoring; absent while core's methods are not read. */
  onScoring?: () => void;
  /** Reads the ranking and the competition again. */
  onChanged: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  if (open && competes) setOpen(false);
  const { found, error, retry, place } = answerKey;
  if (!found && !error) return null;
  const key = found?.key ?? null;
  const rules = predictionRules(stage, strategies);
  return (
    <div ref={place} tabIndex={-1} className="outline-hidden">
      <ObjectCard
        title="Cevap anahtarı"
        action={
          editable ? (
            <span className="flex gap-2">
              {onScoring ? (
                <ActionButton
                  icon={SlidersHorizontal}
                  label="Puanlama"
                  showLabel
                  iconOnlyOnPhone
                  onClick={onScoring}
                />
              ) : null}
              {found && !key?.locked && !competes ? (
                <ActionButton
                  icon={Upload}
                  label={key ? 'Anahtarı değiştir' : 'Anahtar yükle'}
                  showLabel
                  onClick={() => setOpen(true)}
                />
              ) : null}
            </span>
          ) : undefined
        }
      >
        <Note>{scoringSummary(stage, strategies)}</Note>
        {rules ? <Note>{rules}</Note> : null}
        {error ? (
          <ReadFailure
            message={coreProblemMessage(error, 'Cevap anahtarı yüklenemedi')}
            onRetry={retry}
          />
        ) : (
          <KeyState found={key} />
        )}
        {competes && editable ? <Note>{KEY_CLOSED}</Note> : null}
        <Note>
          {`Puanlanmış tahmini olmayan sıralanmaz${competition.stages.length > 1 ? '; birleşik sonuçta bu aşamadan 0 alır' : ''}.`}
        </Note>
      </ObjectCard>
      {editable ? (
        <AnswerKeyDrawer
          competition={competition}
          stage={stage}
          replaces={key !== null}
          open={open}
          onClose={() => setOpen(false)}
          onChanged={() => Promise.all([answerKey.read(), onChanged()])}
        />
      ) : null}
    </div>
  );
}

const hold = (file: File) => heldText(file, KEY_MAX_BYTES);

/** Uploads an answer key and sets it, which core reads at once and may refuse with the line. */
function AnswerKeyDrawer({
  competition,
  stage,
  replaces,
  open,
  onClose,
  onChanged,
}: {
  competition: Competition;
  stage: Stage;
  /** There is a key it takes the place of. */
  replaces: boolean;
  open: boolean;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const [picked, setPicked] = useState<Picked>(null);
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) setPicked(null);
  }
  const { saving, error, setError, save } = useDrawerSave(open);
  // One already up, whose answer to being set was lost: core takes it a second time as the same
  const uploaded = useRef<{ file: File; mediaId: string } | null>(null);
  const file = picked instanceof File ? picked : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) {
      if (picked === null) setError('Dosya seç.');
      return;
    }
    const done = await save(
      async () => {
        try {
          if (uploaded.current?.file !== file)
            uploaded.current = { file, mediaId: (await predictionsApi.uploadKey(file)).id };
          await predictionsApi.setKey(competition.id, stage.id, uploaded.current.mediaId);
          uploaded.current = null;
        } catch (err) {
          if (!unanswered(err)) uploaded.current = null;
          throw err;
        } finally {
          await onChanged();
        }
        notify.success('Cevap anahtarı kaydedildi');
      },
      {
        failed: `${competition.name}: cevap anahtarı kaydedilemedi`,
        why: (err) =>
          unanswered(err)
            ? 'Yanıt gelmedi; anahtar kaydedilmiş olabilir. Yeniden kaydedebilirsin.'
            : keyProblem(err, isError(stage)),
      },
    );
    if (done) onClose();
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={replaces ? 'Cevap anahtarını değiştir' : 'Cevap anahtarı yükle'}
      dirty={!saving && file !== null}
    >
      <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
        <FilePick
          label="Cevap anahtarı (CSV)"
          hold={hold}
          accept=".csv,text/csv"
          picked={picked}
          problemText={(problem) =>
            problem === 'too_large'
              ? 'Dosya çok büyük (en çok 10 MB).'
              : 'Dosya okunamadı. UTF-8 CSV olarak kaydedip yeniden yükle.'
          }
          disabled={saving}
          onPick={(next) => {
            setPicked(next);
            setError(null);
          }}
        >
          UTF-8 CSV, en çok 10 MB ve 200.000 satır.
        </FilePick>
        <div className="space-y-1">
          <FieldLabel>Örnek</FieldLabel>
          <Sample>{isError(stage) ? 'id,value\n1,12.5\n2,8' : 'id,label\n1,kedi\n2,kopek'}</Sample>
        </div>
        <Note>
          Ayraç virgül, ondalık nokta olmalı. Türkçe Excel noktalı virgül ve ondalık virgül yazar.
        </Note>
        <Note>
          {`${replaces ? 'Kayıtlı anahtar geri okunmaz; yenisi onun yerine geçer.' : 'Kaydedilen anahtar geri okunmaz.'} Sırada ya da puanlanmış tahmin varken değişmez.`}
        </Note>
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        <SaveButton focusableWhenDisabled disabled={saving || picked === 'reading'}>
          {saving ? 'Kaydediliyor…' : 'Kaydet'}
        </SaveButton>
      </form>
    </Drawer>
  );
}

/** How many predictions are drawn at first, and with each "Daha fazla". */
const PREDICTION_ROWS = 50;

/** What an Entrant sent, with both scores. The files themselves are told to nobody. */
export function PredictionsDrawer({
  competition,
  stage,
  row,
  onClose,
}: {
  competition: Competition;
  stage: Stage;
  /** Theirs in the ranking; null: closed. */
  row: LeaderboardRow | null;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(row);
  const [rows, setRows] = useState(PREDICTION_ROWS);
  if (row && row !== shown) {
    setShown(row);
    setRows(PREDICTION_ROWS);
  }
  const id = shown?.entrantId;
  const load = useCallback(
    () => predictionsApi.list(competition.id, stage.id, id ?? ''),
    [competition.id, stage.id, id],
  );
  const { found, error, retry, place } = useReadOf<Prediction[]>(id, load, row !== null, row);
  return (
    <Drawer
      open={row !== null}
      onClose={onClose}
      title={shown ? `${shown.displayName}: tahminler` : 'Tahminler'}
    >
      <div ref={place} tabIndex={-1} className="space-y-3 outline-hidden">
        {error ? (
          <ReadFailure
            message={
              closesPrivateScores(error, [stage])
                ? PRIVATE_SCORES_CLOSED
                : coreProblemMessage(error, 'Tahminler yüklenemedi')
            }
            onRetry={retry}
          />
        ) : found === null ? (
          <PageSkeleton variant="list" />
        ) : found.length ? (
          <>
            <Note>
              Sonuçta seçtiklerinin en iyi gizli puanı sayılır. Eksik seçim, genel puanı en iyi
              tahminlerle tamamlanır.
            </Note>
            <ul aria-label="Tahminler" className="divide-border-subtle divide-y text-sm">
              {found.slice(0, rows).map((one) => (
                <PredictionLine key={one.id} prediction={one} />
              ))}
            </ul>
            <MoreRows
              left={found.length - rows}
              name="Tahminler"
              onMore={() => setRows((now) => now + PREDICTION_ROWS)}
            />
          </>
        ) : (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Henüz tahmin yok</p>
        )}
      </div>
    </Drawer>
  );
}

function PredictionLine({ prediction }: { prediction: Prediction }) {
  const { state, submittedAt, publicScore, privateScore, final, fileRemoved } = prediction;
  return (
    <li className="space-y-1 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-foreground min-w-0 flex-1 tabular-nums">
          {when(submittedAt, true)}
        </span>
        {final ? <StatusChip kind="featured" label="Sonuç için seçildi" /> : null}
        {state === 'queued' ? <StatusChip kind="pending" label="Puanlanıyor" /> : null}
        {state === 'failed' ? <StatusChip kind="passive" label="Puanlanamadı" /> : null}
      </div>
      <p className={cn('text-secondary-foreground tabular-nums', TEXT_SECONDARY)}>
        {[
          state === 'scored' ? `Genel ${formatPoints(publicScore)}` : null,
          state === 'scored' && privateScore !== undefined
            ? `Gizli ${formatPoints(privateScore)}`
            : null,
          state === 'failed' ? failureText(prediction) : null,
          fileRemoved ? 'Dosyası silindi' : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </li>
  );
}
