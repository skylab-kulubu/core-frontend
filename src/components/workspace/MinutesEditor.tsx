'use client';

import { Button, cn } from '@skylab-kulubu/skylcn-ui';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { TextArea } from '@/components/chrome/TextArea';
import { MINUTES_NOTES_MAX, type MinutesForm } from '@/lib/team-minutes';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** A person the minutes can name: who chaired, or who an action item is for. */
export type PersonOption = { id: string; name: string };

/** Who chaired, the notes and the decisions, one to a line. */
export function MinutesEditor({
  form,
  onChange,
  people,
  error,
  saving,
  dirty,
  onSave,
  onCancel,
}: {
  form: MinutesForm;
  onChange: (form: MinutesForm) => void;
  people: readonly PersonOption[];
  error: string | null;
  saving: boolean;
  dirty: boolean;
  onSave: () => void;
  /** Back to reading, for minutes already published. */
  onCancel?: () => void;
}) {
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <label className="block max-w-sm space-y-1">
        <FieldLabel>Yöneten</FieldLabel>
        <Select
          value={form.chairId}
          onChange={(event) => onChange({ ...form, chairId: event.target.value })}
        >
          <option value="">Belirtilmedi</option>
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </Select>
      </label>
      <label className="block space-y-1">
        <FieldLabel>Notlar</FieldLabel>
        <TextArea
          rows={12}
          maxLength={MINUTES_NOTES_MAX}
          value={form.notes}
          onChange={(event) => onChange({ ...form, notes: event.target.value })}
          aria-describedby="minutes-notes-hint"
        />
      </label>
      <p id="minutes-notes-hint" className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
        **kalın**, *eğik*, - liste ve bağlantı yazılabilir.
      </p>
      <label className="block space-y-1">
        <FieldLabel>Kararlar</FieldLabel>
        <TextArea
          rows={5}
          value={form.decisions}
          onChange={(event) => onChange({ ...form, decisions: event.target.value })}
          aria-describedby="minutes-decisions-hint"
        />
      </label>
      <p id="minutes-decisions-hint" className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
        Her satır bir karar.
      </p>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <SaveButton pending={saving} disabled={!dirty}>
          Kaydet
        </SaveButton>
        {onCancel ? (
          <Button
            type="button"
            variant="outline"
            className={BUTTON_TEXT}
            disabled={saving}
            onClick={onCancel}
          >
            Vazgeç
          </Button>
        ) : null}
        <span role="status" className={cn('text-muted-foreground', TEXT_SECONDARY)}>
          {dirty ? 'Kaydedilmemiş değişiklik var' : ''}
        </span>
      </div>
    </form>
  );
}
