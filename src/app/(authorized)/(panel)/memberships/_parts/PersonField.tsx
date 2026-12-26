'use client';

import { Button } from '@skylab-kulubu/skylcn-ui';
import { useId, useState } from 'react';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { ListItem, PRESS_THROUGH_END } from '@/components/chrome/ListItem';
import { ListPanel } from '@/components/chrome/ListPanel';
import { PickerDrawer } from '@/components/chrome/PickerDrawer';
import { StatusChip } from '@/components/chrome/StatusChip';
import {
  MEMBER_CANDIDATE_HINT,
  MEMBER_CANDIDATE_MIN,
  usePickerSearch,
} from '@/components/identity/use-person-search';
import { membershipsApi, type MembershipActor } from '@/lib/api/memberships';
import { listStatus } from '@/lib/list-status';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

const NOBODY = 'Hesabı olan kişi bulunamadı';
const FAILED = 'Arama yapılamadı. Yeniden dene.';

export type PickedPerson = { id: string; name: string; email: string };

/** Finds the person in the drawer itself, so the next one in the queue is one field away. */
export function PersonField({
  inputId,
  query,
  onQuery,
  picked,
  onPick,
  onNoAccount,
  fixed,
  disabled,
}: {
  inputId: string;
  query: string;
  onQuery: (query: string) => void;
  picked: PickedPerson | null;
  onPick: (person: PickedPerson | null) => void;
  onNoAccount: () => void;
  /** The person was chosen before the drawer opened. */
  fixed?: boolean;
  disabled: boolean;
}) {
  const { people, loading, failed, ready } = usePickerSearch(
    !picked,
    query,
    membershipsApi.people,
    MEMBER_CANDIDATE_MIN,
  );
  if (picked) {
    return (
      <div className="space-y-1">
        <FieldLabel>Kişi</FieldLabel>
        <div className="border-border bg-card flex items-center gap-2 rounded-md border px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-foreground truncate text-sm font-medium">{picked.name}</p>
            {picked.email ? (
              <p className={`text-muted-foreground truncate ${TEXT_SECONDARY}`}>{picked.email}</p>
            ) : null}
          </div>
          {fixed ? null : (
            <Button
              className={BUTTON_TEXT}
              size="sm"
              aria-label="Kişiyi değiştir"
              disabled={disabled}
              onClick={() => onPick(null)}
            >
              Değiştir
            </Button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <label className="block space-y-1">
        <FieldLabel>Kişi</FieldLabel>
        <Field
          id={inputId}
          type="search"
          autoComplete="off"
          placeholder="Ad, tam e-posta"
          value={query}
          disabled={disabled}
          onChange={(event) => onQuery(event.target.value)}
        />
      </label>
      {failed ? (
        <p role="alert" className="text-destructive text-sm">
          {FAILED}
        </p>
      ) : query.trim() ? (
        <ListPanel
          status={listStatus({
            loading,
            rowCount: people.length,
            emptyMessage: ready ? NOBODY : MEMBER_CANDIDATE_HINT,
          })}
        >
          {people.map((person) => (
            <ListItem
              key={person.id}
              className={PRESS_THROUGH_END}
              title={person.name}
              subtitle={person.email}
              trailing={person.yearMember ? <StatusChip kind="active" label="Üye" /> : undefined}
              onSelect={() => onPick(person)}
            />
          ))}
        </ListPanel>
      ) : null}
      <Button className={BUTTON_TEXT} size="sm" disabled={disabled} onClick={onNoAccount}>
        Hesabı yok
      </Button>
    </div>
  );
}

const ME = 'me';

/** Who took the money: the recorder, unless they name someone else. */
export function ReceiverField({
  receiver,
  onChange,
  invalid,
  describedBy,
  disabled,
}: {
  /** Null: the recorder. */
  receiver: MembershipActor | null;
  onChange: (receiver: MembershipActor | null) => void;
  invalid?: boolean;
  describedBy?: string;
  disabled: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const { people, loading, failed, ready } = usePickerSearch(
    open,
    query,
    membershipsApi.people,
    MEMBER_CANDIDATE_MIN,
  );
  return (
    <div className="space-y-1">
      <span id={`${id}-label`} className="block">
        <FieldLabel>Parayı alan</FieldLabel>
      </span>
      <button
        type="button"
        id={`${id}-value`}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        className="focus-visible:border-skylab-400/50 border-border bg-card text-foreground aria-invalid:border-destructive/50 h-9 w-full truncate rounded-md border px-3 text-left text-sm disabled:opacity-60 pointer-coarse:h-11"
        onClick={() => {
          setQuery('');
          setOpen(true);
        }}
      >
        {receiver ? receiver.name : 'Ben'}
      </button>
      <PickerDrawer
        open={open}
        onClose={() => setOpen(false)}
        title="Parayı alan"
        query={query}
        onQuery={setQuery}
        placeholder="Ad, tam e-posta"
        loading={loading}
        error={failed ? FAILED : null}
        options={[
          ...(receiver && !query.trim() ? [{ id: ME, title: 'Ben' }] : []),
          ...people.map((person) => ({
            id: person.id,
            title: person.name,
            subtitle: person.email,
          })),
        ]}
        emptyMessage={ready ? NOBODY : MEMBER_CANDIDATE_HINT}
        onPick={(picked) => {
          const person = people.find((row) => row.id === picked);
          onChange(person ? { id: person.id, name: person.name } : null);
          setOpen(false);
        }}
      />
    </div>
  );
}
