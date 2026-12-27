'use client';

import {
  DrawerBody,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  Drawer as Panel,
} from '@skylab-kulubu/skylcn-ui';
import { useRef, type ReactNode } from 'react';
import { useConfirm } from '@/lib/ui/use-confirm';
import { DISCARD_ACTION, DISCARD_TITLE } from '@/lib/ui/use-unsaved-changes';
import { whileOpen } from '@/lib/ui/while-open';

type DrawerProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /**
   * Where focus goes on close instead of the control that opened the drawer,
   * e.g. after the drawer deleted its record and that row is going away.
   * Null keeps Base UI's default (back to the opener).
   */
  finalFocus?: () => HTMLElement | null;
  /**
   * Typed work not saved yet: Esc, a click outside or a swipe asks before the
   * drawer closes and drops it. The drawer's own Vazgeç still closes at once.
   */
  dirty?: boolean;
  /** What that question asks, when what would be lost is not typed work. */
  dirtyQuestion?: { title: string; actionLabel: string };
  /** Buttons or links at the end of the title row, such as "Tam sayfa". */
  actions?: ReactNode;
  /** Classes for the panel, such as a wider one for a list's row. */
  className?: string;
};

const FIELD = 'input:not([disabled]), select:not([disabled]), textarea:not([disabled])';

/** Where a panel with a form starts: its first field; of choices, the one that is made. */
function firstField(body: HTMLElement | null) {
  const field = body?.querySelector<HTMLInputElement>(FIELD);
  if (field?.type !== 'radio') return field;
  return body?.querySelector<HTMLElement>(`input[name="${field.name}"]:checked`) ?? field;
}

/** A side panel from the right with a title; skylcn-ui's Drawer, swiped or Esc to close. */
export function Drawer({
  open,
  onClose,
  title,
  children,
  finalFocus,
  dirty,
  dirtyQuestion = { title: DISCARD_TITLE, actionLabel: DISCARD_ACTION },
  actions,
  className,
}: DrawerProps) {
  const body = useRef<HTMLDivElement>(null);
  const [confirm, confirmDialog] = useConfirm();
  function requestClose() {
    if (!dirty) {
      onClose();
      return;
    }
    confirm({
      ...dirtyQuestion,
      destructive: true,
      closesDrawer: true,
      onConfirm: onClose,
    });
  }
  return (
    <Panel open={open} onOpenChange={(next) => (next ? undefined : requestClose())}>
      <DrawerContent
        {...whileOpen(open)}
        className={className}
        initialFocus={() => firstField(body.current) ?? true}
        finalFocus={finalFocus ? () => finalFocus() ?? true : undefined}
      >
        <DrawerHeader className={actions ? 'flex-row items-center gap-2' : undefined}>
          <DrawerTitle className={actions ? 'flex-1' : undefined}>{title}</DrawerTitle>
          {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
        </DrawerHeader>
        <DrawerBody ref={body} className="flex flex-col gap-3">
          {children}
        </DrawerBody>
        {confirmDialog}
      </DrawerContent>
    </Panel>
  );
}
