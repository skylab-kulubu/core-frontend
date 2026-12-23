'use client';

import { useId } from 'react';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { TextArea } from '@/components/chrome/TextArea';
import { NEWS_LIMITS } from '@/lib/news-form';

/** A note the decision asks for, kept in a ref by the question that shows it. */
export function NoteField({
  label,
  onChange,
  required,
}: {
  label: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="block space-y-1">
      <FieldLabel>{required ? label : `${label} (isteğe bağlı)`}</FieldLabel>
      <TextArea
        id={id}
        rows={3}
        maxLength={NEWS_LIMITS.changeNote}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}
