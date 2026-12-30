'use client';

import { useEffect, useMemo, useState } from 'react';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { PickerDrawer } from '@/components/chrome/PickerDrawer';
import { identityApi, type Person } from '@/lib/api/identity';
import { pickerMatch } from '@/lib/picker';
import { cappedNote, PERSON_SEARCH_HINT, usePersonSearch } from './use-person-search';

export function personLabel(person: Person): string {
  return `${person.firstName} ${person.lastName}`.trim() || person.email;
}

export function PersonPick({
  valueId,
  onChange,
  onPicked,
  label = 'Kişi',
  searchPeople,
  limit,
}: {
  valueId: string;
  onChange: (id: string) => void;
  onPicked?: (person: Person | null) => void;
  label?: string;
  /**
   * Who is searched instead of the club's users, for a reader core refuses those. The person chosen
   * before is not read either: without a name to show, the box says so, never the id.
   */
  searchPeople?: (query: string) => Promise<Person[]>;
  /** How many people an answer of `searchPeople` holds at most. */
  limit?: number;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Person | null>(null);
  const [unread, setUnread] = useState(false);
  const { people, loading, failed, ready } = usePersonSearch(open, query, searchPeople);

  useEffect(() => {
    if (!valueId) {
      setPicked(null);
      return;
    }
    let cancelled = false;
    setUnread(Boolean(searchPeople));
    if (searchPeople) return;
    identityApi
      .getUser(valueId)
      .then((card) => {
        if (cancelled) return;
        setPicked({
          id: card.id,
          email: card.email,
          firstName: card.firstName,
          lastName: card.lastName,
        });
      })
      .catch(() => {
        if (!cancelled) setUnread(true);
      });
    return () => {
      cancelled = true;
    };
  }, [searchPeople, valueId]);

  const selected = useMemo(() => {
    if (picked && picked.id === valueId) return picked;
    return people.find((person) => person.id === valueId) ?? null;
  }, [people, picked, valueId]);

  return (
    <>
      <label className="block space-y-1">
        <FieldLabel>{label}</FieldLabel>
        <button
          type="button"
          aria-label="Kişi seç"
          className="focus:border-skylab-400/50 border-border bg-card text-foreground h-8 w-full rounded-md border px-3 text-left text-sm"
          onClick={() => {
            setQuery('');
            setOpen(true);
          }}
        >
          {selected
            ? personLabel(selected)
            : valueId
              ? unread
                ? 'Adı yüklenemedi'
                : 'Yükleniyor…'
              : 'Kişi seç'}
        </button>
      </label>
      <PickerDrawer
        open={open}
        onClose={() => setOpen(false)}
        title="Kişi seç"
        query={query}
        onQuery={setQuery}
        placeholder="Ad, e-posta"
        loading={loading}
        failed={failed}
        note={limit ? cappedNote(people.length, limit) : undefined}
        options={people
          .filter((person) => pickerMatch(query, person.email, person.firstName, person.lastName))
          .map((person) => ({
            id: person.id,
            title: personLabel(person),
            subtitle: person.email,
          }))}
        emptyMessage={ready ? 'Kullanıcı yok' : PERSON_SEARCH_HINT}
        onPick={(id) => {
          const person = people.find((row) => row.id === id) ?? null;
          setPicked(person);
          onChange(id);
          onPicked?.(person);
          setOpen(false);
        }}
      />
    </>
  );
}
