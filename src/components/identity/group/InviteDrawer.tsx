'use client';

import { useToast } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useState, type FormEvent } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { teamInvitationsApi } from '@/lib/api/team-invitations';
import { invitationProblem, looksLikeAddress } from '@/lib/team-invitations';
import { useNotify } from '@/lib/ui/use-notify';

/**
 * E-postayla davet et: one address. core answers the same whether or not it has an account, and
 * so does the panel.
 */
export function InviteDrawer({
  groupId,
  open,
  address,
  isWaiting,
  onClose,
  onSent,
  finalFocus,
}: {
  groupId: string;
  open: boolean;
  /** The address already typed in the candidate search, else ''. */
  address: string;
  /** Whether the Team's list already shows this invitation waiting. */
  isWaiting: (id: string) => boolean;
  onClose: () => void;
  onSent: () => void;
  finalFocus: () => HTMLElement | null;
}) {
  const notify = useNotify();
  const { add: toast } = useToast();
  const [email, setEmail] = useState(address);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setEmail(address);
    setError(null);
  }, [open, address]);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    if (!looksLikeAddress(email)) {
      setError('Geçerli bir e-posta adresi yaz.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      const { id } = await teamInvitationsApi.create(groupId, email.trim());
      if (isWaiting(id)) toast({ title: 'Bu adresin daveti zaten bekliyor.', type: 'info' });
      else notify.success('Davet gönderildi');
      onClose();
      onSent();
    } catch (err) {
      setError(
        invitationProblem(err, 'Davet gönderilemedi', 'Bu ekibe şu an davet gönderilemiyor.'),
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={() => {
        if (!sending) onClose();
      }}
      title="E-postayla davet et"
      finalFocus={finalFocus}
    >
      <form className="space-y-3" noValidate onSubmit={send}>
        <label className="block space-y-1">
          <FieldLabel>E-posta</FieldLabel>
          <Field
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={Boolean(error) || undefined}
            autoComplete="off"
            required
          />
        </label>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <SaveButton disabled={sending}>{sending ? 'Gönderiliyor…' : 'Davet gönder'}</SaveButton>
      </form>
    </Drawer>
  );
}
