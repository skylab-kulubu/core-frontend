'use client';

import {
  Button,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useSkylcn,
  useToast,
} from '@skylab-kulubu/skylcn-ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { coreProblemMessage } from '@/lib/core-problems';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';

/** The description's closing line for a removal core can undo. */
export const UNDO_HINT = 'Hemen ardından çıkan bildirimdeki Geri al ile geri getirebilirsin.';

const DEFAULT_FAILURE = 'İşlem tamamlanamadı. Tekrar dene.';

/** How long the dialog holds the reader before letting them leave a request that has not answered. */
export const CONFIRM_STALL_MS = 25_000;

export const STALLED_TEXT = 'Sunucu yanıt vermedi; sonucu listeden denetle.';

export type ConfirmRequest = {
  /** Names the action and its target: '"Açılış" oturumu silinsin mi?' */
  title: string;
  /** What happens next: who is told, whether it can be undone. */
  description?: string;
  /**
   * Fields the question asks for before the action (a reason, a box to
   * tick), below the description. They keep their own state; `onConfirm`
   * reads it.
   */
  content?: ReactNode;
  /** A verb for the action, such as "Oturumu sil"; never "Tamam". */
  actionLabel: string;
  /** The action cannot be run now; the question says why, and only Vazgeç is left. */
  blocked?: boolean;
  /** Off for a confirmed action that removes nothing, such as a retry. */
  destructive?: boolean;
  /**
   * Does the work and says it went through (the success or Geri al toast).
   * A throw keeps the dialog open with `failure` in it. Work made of several requests calls
   * `answered` after each one: the wait for core starts over, so a long batch does not stall.
   */
  onConfirm: (answered: () => void) => void | Promise<void>;
  /**
   * Runs when the reader leaves the question without the action going through (Vazgeç,
   * Escape), for a field that showed the change being asked about to show what is saved again.
   */
  onCancel?: () => void;
  /**
   * What to say in the dialog when `onConfirm` throws: the fallback for the
   * panel's one problem text (core-problems), or a function for another
   * service's wording. core's English title and detail never reach the reader.
   */
  failure?: string | ((error: unknown) => string);
  /**
   * What the question says or asks for after `onConfirm` throws, when that changed: a
   * retry of a partly refused batch names only the ones left.
   */
  afterFailure?: (
    error: unknown,
  ) => Partial<Pick<ConfirmRequest, 'title' | 'description' | 'content' | 'blocked'>> | void;
  /**
   * The action closes the drawer the question sits in, so on success that
   * drawer, not this dialog, decides where focus goes.
   */
  closesDrawer?: boolean;
  /**
   * Where focus goes after a success when the button that asked is gone with what was removed;
   * back to that button without it.
   */
  focusAfter?: () => HTMLElement | null | undefined;
};

/**
 * A button that went off while its request ran let the keyboard go: puts it on `to`, unless it is
 * somewhere in the window still.
 */
export function takeBackFocus(window: HTMLElement | null, to: HTMLElement | null) {
  const at = document.activeElement;
  if (!window?.contains(at) || at?.matches(':disabled')) to?.focus();
}

function failureText(request: ConfirmRequest, error: unknown): string {
  if (typeof request.failure === 'function') return request.failure(error);
  return coreProblemMessage(error, request.failure ?? DEFAULT_FAILURE);
}

/**
 * Asks before a destructive action. It is skylcn-ui's ConfirmDialog put
 * together from the same Dialog parts and classes, because the dialog needs
 * two things ConfirmDialog cannot do yet: a Vazgeç that is disabled while
 * the action runs, and an error line in the dialog. Focus starts on Vazgeç,
 * and the action button takes the destructive tone.
 *
 * While the action runs the dialog stays open and its button shows as
 * pending. A refusal is said inside the dialog, and only a success closes it.
 * If core does not answer within CONFIRM_STALL_MS the dialog says so and can
 * be closed. The request is not cancelled, because a delete may already have
 * gone through: a late success still shows its toast, and a late refusal
 * after the dialog has closed becomes an error toast.
 *
 * A closing dialog is still on screen for a moment: its button does nothing then,
 * its buttons keep the look they had, and focus that has moved on is left where it is.
 *
 * The third value is whether a question is on screen, closing included: once it is false the
 * keyboard is back on the page.
 *
 * Render `dialog` once. When the action sits in a drawer, render it inside
 * the drawer so the question opens over it.
 */
export function useConfirm(): [
  ask: (request: ConfirmRequest) => void,
  dialog: ReactNode,
  onScreen: boolean,
] {
  const { messages } = useSkylcn();
  const { add } = useToast();
  // The last request stays shown while the dialog closes, so its text does not blank out
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [open, setOpen] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [pending, setPending] = useState(false);
  const [stalled, setStalled] = useState(false);
  // The action answered before its loader showed: none starts while the dialog closes
  const [quick, setQuick] = useState(false);
  // How many of the action's requests have answered; each one restarts the wait
  const [answers, setAnswers] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const opener = useRef<Element | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  // Synchronous guards: a second click in the same batch, and a late answer for an earlier question
  const running = useRef(false);
  const succeeded = useRef(false);
  const run = useRef(0);
  const openRef = useRef(false);
  openRef.current = open;

  useEffect(() => {
    if (!pending || !open) return;
    const timer = setTimeout(() => setStalled(true), CONFIRM_STALL_MS);
    return () => clearTimeout(timer);
  }, [pending, open, answers]);

  // Once the wait runs out, Vazgeç is the way out: put the keyboard on it
  useEffect(() => {
    if (stalled) cancel.current?.focus();
  }, [stalled]);

  // Like ConfirmDialog: after a refusal the keyboard is on the way out, not behind the dialog
  useEffect(() => {
    if (error) takeBackFocus(popup.current, cancel.current);
  }, [error]);

  const close = () => {
    setOpen(false);
    setError(null);
    if (!succeeded.current) request?.onCancel?.();
  };

  const ask = (next: ConfirmRequest) => {
    run.current += 1;
    opener.current = document.activeElement;
    running.current = false;
    succeeded.current = false;
    setRequest(next);
    setError(null);
    setPending(false);
    setStalled(false);
    setQuick(false);
    setOpen(true);
    setOnScreen(true);
  };

  const confirm = async () => {
    if (!request || request.blocked || running.current) return;
    // Done or left: the dialog is only closing
    if (succeeded.current || !openRef.current) return;
    running.current = true;
    const id = run.current;
    setStalled(false);
    setError(null);
    try {
      const work = request.onConfirm(() => {
        if (id !== run.current) return;
        setAnswers((count) => count + 1);
        setStalled(false);
      });
      // Work done at once has nothing to wait for, nor has a question it asked meanwhile
      if (work && id === run.current) setPending(true);
      await work;
      if (id === run.current) {
        succeeded.current = true;
        setQuick(!action.current?.hasAttribute('aria-busy'));
        setOpen(false);
      }
    } catch (err) {
      const text = failureText(request, err);
      if (id === run.current && openRef.current) {
        const next = request.afterFailure?.(err);
        if (next) setRequest({ ...request, ...next });
        setError(text);
      }
      // The reader left the stalled dialog, maybe for another question: a toast is the only place left
      else
        add({ title: 'İşlem tamamlanamadı', description: text, type: 'error', priority: 'high' });
    } finally {
      if (id === run.current) {
        running.current = false;
        // After a success nothing in the closing dialog changes: it stays pending until the next question
        if (!succeeded.current) {
          setPending(false);
          setStalled(false);
        }
      }
    }
  };

  // Until core answers or stalls, the reader cannot leave: the result belongs here
  const locked = pending && !stalled;
  // A question blocked by its own answer: the action under the keyboard went dead
  const blocked = Boolean(request?.blocked);
  useEffect(() => {
    if (blocked && !locked) cancel.current?.focus();
  }, [blocked, locked]);
  const alert = error ?? (stalled ? STALLED_TEXT : null);
  // On a phone a long question is taller than the screen, and its button far below the line
  const alertLine = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (alert) alertLine.current?.scrollIntoView?.({ block: 'nearest' });
  }, [alert, answers, pending]);
  const dialog = (
    <Dialog
      open={open}
      // Like ConfirmDialog (an alert dialog): a click outside never closes the question
      disablePointerDismissal
      onOpenChange={(next) => {
        if (next) setOpen(true);
        else if (!locked) close();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) setOnScreen(false);
      }}
    >
      <DialogContent
        ref={popup}
        hideClose
        role="alertdialog"
        data-slot="confirm-dialog"
        initialFocus={cancel}
        finalFocus={() => {
          const after = succeeded.current ? request?.focusAfter?.() : null;
          // Focus that went elsewhere while the dialog closed, such as into a drawer, stays there.
          // What holds the place it goes back to is not elsewhere: the page, or the drawer around
          // it, takes focus when the focused control goes away
          const at = document.activeElement;
          const back = after ?? opener.current;
          if (at && at !== document.body && !popup.current?.contains(at) && !at.contains(back))
            return false;
          if (!succeeded.current) return true;
          return after ?? !request?.closesDrawer;
        }}
      >
        <DialogHeader className="pr-5">
          <DialogTitle>{request?.title ?? ''}</DialogTitle>
          {request?.description ? (
            <DialogDescription>{request.description}</DialogDescription>
          ) : null}
          {alert ? (
            <p
              ref={alertLine}
              role="alert"
              className="border-destructive/30 bg-destructive/10 text-destructive mt-3 scroll-my-4 rounded-md border px-3 py-2 text-[13px]/5"
            >
              {alert}
            </p>
          ) : null}
        </DialogHeader>
        {request?.content ? (
          <DialogBody className="space-y-3 pt-0">{request.content}</DialogBody>
        ) : null}
        <DialogFooter className="mt-4">
          <DialogClose
            render={
              <Button
                className={BUTTON_TEXT}
                ref={cancel}
                disabled={locked}
                aria-disabled={locked || undefined}
              />
            }
          >
            {messages.cancel}
          </DialogClose>
          <Button
            className={BUTTON_TEXT}
            ref={action}
            variant={(request?.destructive ?? true) ? 'destructive' : 'primary'}
            pending={pending && !quick}
            disabled={request?.blocked || pending}
            onClick={() => void confirm()}
          >
            {request?.actionLabel ?? ''}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return [ask, dialog, onScreen];
}
