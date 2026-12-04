'use client';

import { Button } from '@skylab-kulubu/skylcn-ui';
import { Plus, X } from 'lucide-react';
import { Field } from '@/components/chrome/Field';
import type { NewsLink } from '@/lib/api/news';
import { NEWS_LIMITS } from '@/lib/news-form';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';

/** The News's links: up to 10, each an address and its words. */
export function NewsLinksField({
  value,
  onChange,
}: {
  value: NewsLink[];
  onChange: (links: NewsLink[]) => void;
}) {
  function edit(index: number, change: Partial<NewsLink>) {
    onChange(value.map((row, at) => (at === index ? { ...row, ...change } : row)));
  }
  return (
    <div className="space-y-2">
      {value.map((row, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <Field
            aria-label={`${index + 1}. bağlantının adı`}
            placeholder="Ad"
            className="min-w-32 flex-1"
            value={row.label}
            maxLength={NEWS_LIMITS.label}
            onChange={(event) => edit(index, { label: event.target.value })}
          />
          <Field
            aria-label={`${index + 1}. bağlantının adresi`}
            placeholder="https://…"
            inputMode="url"
            className="min-w-48 flex-[2]"
            value={row.url}
            onChange={(event) => edit(index, { url: event.target.value })}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={BUTTON_TEXT}
            aria-label={`${index + 1}. bağlantıyı kaldır`}
            onClick={() => onChange(value.filter((_, at) => at !== index))}
          >
            <X aria-hidden />
          </Button>
        </div>
      ))}
      {value.length < NEWS_LIMITS.links ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={BUTTON_TEXT}
          onClick={() => onChange([...value, { url: '', label: '' }])}
        >
          <Plus aria-hidden />
          Bağlantı ekle
        </Button>
      ) : null}
    </div>
  );
}
