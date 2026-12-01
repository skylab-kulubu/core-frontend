'use client';

import { MenuItem } from '@skylab-kulubu/skylcn-ui';
import { KeyRound, Mail, Power } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { userAccountApi, type PasswordResult, type UserAccount } from '@/lib/api/user-account';
import { coreProblemMessage } from '@/lib/core-problems';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { TemporaryPasswordDialog } from './AccountDialogs';

export type AccountCommands = {
  /** The account's commands for the person card's Diğer menu; none when the reader may not. */
  items: ReactNode[];
  /** Clears a temporary lock; undefined when the reader may not. */
  unlock?: () => void;
  /** Why the last command without a question did not go through. */
  error: string | null;
  /** The questions and the password dialog the commands open. */
  dialogs: ReactNode;
};

/**
 * The account commands that act on the whole account (sign-in on or off, a password reset
 * e-mail, a temporary password, the lock), for the person card's one command menu. Every change
 * asks core; nothing is offered where core said the reader may not (`account.can`).
 */
export function useAccountCommands({
  account,
  personName,
  onChanged,
}: {
  account: UserAccount | null;
  personName: string;
  onChanged: () => Promise<void> | void;
}): AccountCommands {
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const manage = account?.status === 'active' && account.can.manage;

  async function run(action: () => Promise<unknown>, done: string, failed: string) {
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(coreProblemMessage(err, failed));
      return;
    }
    notify.success(done);
    await onChanged();
  }

  if (!account || !manage) return { items: [], error, dialogs: confirmDialog };
  const id = account.id;
  const primary = account.email?.primary;

  function ask(
    title: string,
    actionLabel: string,
    action: () => Promise<unknown>,
    done: string,
    failure: string,
    options: { description?: string; destructive?: boolean } = {},
  ) {
    confirm({
      title,
      description: options.description,
      actionLabel,
      destructive: options.destructive,
      onConfirm: async () => {
        await action();
        notify.success(done);
        await onChanged();
      },
      failure,
    });
  }

  const items = [
    <MenuItem
      key="password-mail"
      icon={Mail}
      onClick={() =>
        ask(
          'Parola sıfırlama e-postası gönderilsin mi?',
          'Gönder',
          () => userAccountApi.sendPasswordMail(id),
          'Sıfırlama e-postası gönderildi',
          'E-posta gönderilemedi',
          { description: primary ? `Alıcı: ${primary}` : undefined },
        )
      }
    >
      Parola sıfırlama e-postası
    </MenuItem>,
    <MenuItem key="password" icon={KeyRound} onClick={() => setPasswordOpen(true)}>
      Geçici parola
    </MenuItem>,
    account.enabled ? (
      <MenuItem
        key="enabled"
        icon={Power}
        destructive
        onClick={() =>
          ask(
            `${personName} devre dışı bırakılsın mı?`,
            'Devre dışı bırak',
            () => userAccountApi.setEnabled(id, false),
            'Hesap devre dışı',
            'Hesap devre dışı bırakılamadı',
            { description: 'Oturum açamaz; açık oturumları kapanır.', destructive: true },
          )
        }
      >
        Devre dışı bırak
      </MenuItem>
    ) : (
      <MenuItem
        key="enabled"
        icon={Power}
        onClick={() =>
          void run(
            () => userAccountApi.setEnabled(id, true),
            'Hesap etkin',
            'Hesap etkinleştirilemedi',
          )
        }
      >
        Etkinleştir
      </MenuItem>
    ),
  ];

  return {
    items,
    unlock: account.lockout.locked
      ? () => void run(() => userAccountApi.clearLockout(id), 'Kilit açıldı', 'Kilit açılamadı')
      : undefined,
    error,
    dialogs: (
      <>
        {confirmDialog}
        <TemporaryPasswordDialog
          open={passwordOpen}
          onOpenChange={(open) => {
            setPasswordOpen(open);
            if (!open) void onChanged();
          }}
          personName={personName}
          onSet={(password): Promise<PasswordResult> => userAccountApi.setPassword(id, password)}
        />
      </>
    ),
  };
}
