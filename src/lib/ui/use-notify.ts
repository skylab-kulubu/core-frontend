'use client';

import { useToast } from '@skylab-kulubu/skylcn-ui';
import { useMemo } from 'react';
import { ProblemError } from '@/lib/api/core';
import { coreProblemMessage, EVENT_RESTORE_NOT_DRAFT } from '@/lib/core-problems';

/**
 * Why Geri al did not work, in Turkish: the panel's one problem text
 * (core-problems), with 403/404/409 worded for undoing.
 */
export function undoFailureReason(err: unknown): string {
  // Undoing an Event's delete is its restore
  if (err instanceof ProblemError && err.code === 'event_not_draft') return EVENT_RESTORE_NOT_DRAFT;
  return coreProblemMessage(err, 'Geri alma tamamlanamadı. Sayfayı yenileyip tekrar dene.', {
    403: 'Bunu geri almaya yetkin yok.',
    404: 'Kayıt bulunamadı; bu arada kalıcı olarak silinmiş olabilir.',
    409: 'Bu kayıt artık geri alınamıyor: bağlı olduğu etkinlik ya da gün silinmiş veya etkinlik aktif değil.',
  });
}

/**
 * Says that a write went through, as a short toast in the app's polite live
 * region (skylcn-ui's ToastProvider). Errors are not toasts: they stay where
 * the work is, in the form or drawer that sent it. The exceptions are a failed Geri al, whose only
 * place is the toast it was pressed in, and a tab the browser blocked.
 */
export function useNotify() {
  const { add, close } = useToast();
  return useMemo(
    () => ({
      /** `description`: a second line, such as a capacity gone past. */
      success(title: string, description?: string) {
        add(description ? { title, description, type: 'success' } : { title, type: 'success' });
      },
      /** Says a write went through and offers the next step on the toast, such as a mail. */
      withAction(title: string, label: string, onClick: () => void) {
        const id = add({
          title,
          type: 'success',
          actionProps: {
            children: label,
            onClick: () => {
              close(id);
              onClick();
            },
          },
        });
      },
      /**
       * Says the browser blocked a tab and offers its address on the toast, which stays until
       * closed: opened from this click, it is no pop-up. An address with an `expiresAt` is offered
       * until then: the toast closes, and a late click (a clock that slept) opens nothing.
       */
      unopenedTab(label: string, href: string, expiresAt = '') {
        const until = Date.parse(expiresAt);
        const id = add({
          title: 'Sekme açılamadı.',
          type: 'error',
          actionProps: {
            children: label,
            onClick: () => {
              if (Date.now() >= until) return;
              window.open(href, '_blank', 'noopener,noreferrer');
            },
          },
        });
        // Not the toast's own timeout, which waits while it is hovered or focused
        if (!Number.isNaN(until)) window.setTimeout(() => close(id), until - Date.now());
      },
      /**
       * Says a removal went through and offers Geri al while the toast shows.
       * How long each toast stays is skylcn-ui's (useToast): a plain one five
       * seconds, one with an action ten, an error until it is closed, all
       * paused while hovered or focused. `undo` calls core's restore; `undone`
       * is said once it worked, the problem if it did not.
       */
      undoable(title: string, undo: () => Promise<unknown>, undone: string) {
        const id = add({
          title,
          type: 'success',
          actionProps: {
            children: 'Geri al',
            onClick: () => {
              close(id);
              undo().then(
                () => add({ title: undone, type: 'success' }),
                // Read out at once: the reader may have looked away
                (err: unknown) =>
                  add({
                    title: 'Geri alınamadı',
                    description: undoFailureReason(err),
                    type: 'error',
                    priority: 'high',
                  }),
              );
            },
          },
        });
      },
    }),
    [add, close],
  );
}
