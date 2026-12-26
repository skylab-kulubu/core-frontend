'use client';

import { Button } from '@skylab-kulubu/skylcn-ui';
import { Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useNotify } from '@/lib/ui/use-notify';

export function ErrorLine({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
      {children}
    </p>
  ) : null;
}

/** Copies a text; when the browser refuses, the field holding it is selected instead. */
export function useCopy() {
  const notify = useNotify();
  const [error, setError] = useState<string | null>(null);
  const copy = async (
    text: string,
    field: HTMLInputElement | HTMLTextAreaElement | null,
    done: string,
  ): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      setError(null);
      notify.success(done);
      return true;
    } catch {
      field?.focus();
      field?.select();
      setError('Kopyalanamadı; seçili metni kendin kopyala.');
      return false;
    }
  };
  return { copy, error };
}

/** An address to copy, whole in a field so it can also be selected by hand. */
export function Address({
  label,
  value,
  focus,
}: {
  label: string;
  value: string;
  focus?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const { copy, error } = useCopy();
  const input = () => box.current?.querySelector('input') ?? null;
  // The form it replaced had the focus
  useEffect(() => {
    if (focus) box.current?.querySelector('input')?.focus();
  }, [focus]);
  return (
    <div ref={box} className="space-y-1.5">
      <label className="block space-y-1">
        <FieldLabel>{label}</FieldLabel>
        <Field readOnly value={value} onFocus={(event) => event.currentTarget.select()} />
      </label>
      <Button
        type="button"
        variant="outline"
        className={BUTTON_TEXT}
        onClick={() => void copy(value, input(), 'Link kopyalandı')}
      >
        <Copy aria-hidden />
        Linki kopyala
      </Button>
      <ErrorLine>{error}</ErrorLine>
    </div>
  );
}
