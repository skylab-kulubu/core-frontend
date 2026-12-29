'use client';

import { Button, MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import { ArrowDown, ArrowUp, Pencil, Trash2, Undo2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { RowMenu } from '@/components/chrome/ListPage';
import type { Question } from '@/lib/api/competition-questions';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * What a Stage is scored on, in its order, with those taken out of the scoring under it: its
 * questions, or the criteria of its judges.
 */
export function StageItems({
  items,
  label,
  none,
  goneLabel,
  nameOf,
  titleOf,
  stateOf,
  menuOf,
  goneTitleOf,
  worthOf,
  editable,
  onEdit,
  onMove,
  onArchived,
}: {
  /** The archived ones too. */
  items: Question[];
  label: string;
  /** Said when there are none. */
  none: string;
  goneLabel: string;
  /** What one is called on its buttons: "A sorusu". */
  nameOf: (item: Question) => string;
  titleOf: (item: Question) => ReactNode;
  /** On a line of its own under the title. */
  stateOf?: (item: Question) => ReactNode;
  /** After "Düzenle" in its menu. */
  menuOf?: (item: Question) => ReactNode;
  goneTitleOf: (item: Question) => string;
  /** At the end of its line. */
  worthOf: (item: Question) => ReactNode;
  editable: boolean;
  onEdit: (item: Question) => void;
  /** Into the place of `to`. */
  onMove: (item: Question, to: Question) => void;
  /** Taken out of the scoring (`out`), or back into it. */
  onArchived: (item: Question, out: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const live = items.filter((one) => !one.archivedAt);
  const archived = items.filter((one) => one.archivedAt);
  return (
    <>
      {live.length ? (
        <ol aria-label={label} className="divide-border-subtle divide-y">
          {live.map((item, at) => {
            const worth = worthOf(item);
            return (
              <li key={item.id} className="flex min-h-10 items-center gap-3 py-1 text-sm">
                <span className="text-foreground min-w-0 flex-1 break-words">
                  {titleOf(item)}
                  {stateOf?.(item)}
                </span>
                {worth ? (
                  <span className="text-secondary-foreground max-w-1/2 shrink-0 text-right tabular-nums">
                    {worth}
                  </span>
                ) : null}
                {editable ? (
                  <RowMenu rowName={nameOf(item)}>
                    <MenuItem icon={Pencil} onClick={() => onEdit(item)}>
                      Düzenle
                    </MenuItem>
                    {menuOf?.(item)}
                    {at > 0 ? (
                      <MenuItem icon={ArrowUp} onClick={() => onMove(item, live[at - 1])}>
                        Yukarı taşı
                      </MenuItem>
                    ) : null}
                    {at < live.length - 1 ? (
                      <MenuItem icon={ArrowDown} onClick={() => onMove(item, live[at + 1])}>
                        Aşağı taşı
                      </MenuItem>
                    ) : null}
                    <MenuItem icon={Trash2} destructive onClick={() => onArchived(item, true)}>
                      Kaldır…
                    </MenuItem>
                  </RowMenu>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>{none}</p>
      )}
      {archived.length ? (
        <div className="space-y-1">
          <button
            type="button"
            className="text-skylab-300 text-[13px]/5 hover:underline"
            aria-expanded={open}
            onClick={() => setOpen((shown) => !shown)}
          >
            {goneLabel} ({archived.length})
          </button>
          {open ? (
            <ul aria-label={goneLabel} className="divide-border-subtle divide-y">
              {archived.map((item) => (
                <li key={item.id} className="flex min-h-10 items-center gap-3 py-1 text-sm">
                  <span className="text-subtle-foreground min-w-0 flex-1 break-words">
                    {goneTitleOf(item)}
                  </span>
                  {editable ? (
                    <Button
                      className={cn('shrink-0', BUTTON_TEXT)}
                      size="sm"
                      variant="outline"
                      aria-label={`${nameOf(item)}: geri getir`}
                      onClick={() => onArchived(item, false)}
                    >
                      <Undo2 aria-hidden />
                      Geri getir
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
