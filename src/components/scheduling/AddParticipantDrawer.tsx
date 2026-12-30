'use client';

import { useState } from 'react';
import { Notice } from '@skylab-kulubu/skylcn-ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { PersonPick } from '@/components/identity/PersonPick';
import { coreProblemMessage } from '@/lib/core-problems';
import {
  ASSIGNABLE_USERS_LIMIT,
  ticketsApi,
  type GuestApplyBody,
  type Ticket,
} from '@/lib/api/tickets';
import { capacityFigure, capacityFull, overCapacityLine } from '@/lib/capacity';
import { useNotify } from '@/lib/ui/use-notify';

const memberSchema = z.object({
  personId: z.string().trim().min(1, 'Kişi seç'),
});

const guestSchema = z.object({
  firstName: z.string().trim().min(1, 'Ad zorunlu'),
  lastName: z.string().trim().min(1, 'Soyad zorunlu'),
  email: z.string().trim().email('Geçerli bir e-posta girin'),
  phone: z.string().trim(),
});

type MemberForm = z.infer<typeof memberSchema>;
type GuestForm = z.infer<typeof guestSchema>;

export function AddParticipantDrawer({
  open,
  onClose,
  eventId,
  onCreated,
  capacity,
  activeTickets,
}: {
  open: boolean;
  onClose: () => void;
  eventId: string;
  onCreated: (ticket: Ticket) => void;
  /** The Event's capacity (0: none) and its active Tickets, to warn before going past it. */
  capacity?: number;
  activeTickets?: number;
}) {
  const [error, setError] = useState<string | null>(null);
  const notify = useNotify();
  const memberForm = useForm<MemberForm>({
    resolver: zodResolver(memberSchema),
    defaultValues: { personId: '' },
  });
  const guestForm = useForm<GuestForm>({
    resolver: zodResolver(guestSchema),
    defaultValues: { firstName: '', lastName: '', email: '', phone: '' },
  });
  const personId = memberForm.watch('personId');
  const pending = memberForm.formState.isSubmitting || guestForm.formState.isSubmitting;
  const active = activeTickets ?? 0;
  const full = activeTickets !== undefined && capacityFull(active, capacity);

  /** The toast; core says when the write went past the capacity (`overCapacity`). */
  function written(title: string, ticket: Ticket) {
    if (ticket.overCapacity) notify.success(title, overCapacityLine(active + 1, capacity));
    else notify.success(title);
  }

  function reset() {
    memberForm.reset();
    guestForm.reset();
    setError(null);
  }

  return (
    <Drawer
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Katılımcı ekle"
      dirty={memberForm.formState.isDirty || guestForm.formState.isDirty}
    >
      <div className="space-y-6">
        {full ? (
          <Notice tone="warning" title={`Kontenjan dolu (${capacityFigure(active, capacity)})`}>
            Eklenen kişi kontenjanı aşar.
          </Notice>
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <form
          className="space-y-3"
          noValidate
          onSubmit={memberForm.handleSubmit(async ({ personId: selectedPersonId }) => {
            setError(null);
            try {
              const ticket = await ticketsApi.applyForOther(eventId, selectedPersonId);
              reset();
              onCreated(ticket);
              onClose();
              written('Kayıt hesabıyla yazıldı', ticket);
            } catch (err) {
              setError(coreProblemMessage(err, 'Kayıt yazılamadı'));
            }
          })}
        >
          <PersonPick
            valueId={personId}
            onChange={(value) => memberForm.setValue('personId', value, { shouldValidate: true })}
            searchPeople={(query) => ticketsApi.listAssignableUsers(eventId, query)}
            limit={ASSIGNABLE_USERS_LIMIT}
          />
          {memberForm.formState.errors.personId ? (
            <p className="text-destructive text-[13px]/5">
              {memberForm.formState.errors.personId.message}
            </p>
          ) : null}
          <SaveButton disabled={pending || !personId}>
            {memberForm.formState.isSubmitting ? 'Yazılıyor…' : 'Hesabıyla kaydet'}
          </SaveButton>
        </form>
        <form
          className="space-y-3"
          noValidate
          onSubmit={guestForm.handleSubmit(async (guest) => {
            setError(null);
            try {
              const body: GuestApplyBody = {
                firstName: guest.firstName,
                lastName: guest.lastName,
                email: guest.email,
              };
              if (guest.phone) body.phoneNumber = guest.phone;
              const ticket = await ticketsApi.applyGuest(eventId, body);
              reset();
              onCreated(ticket);
              onClose();
              written('Misafir kaydı yazıldı', ticket);
            } catch (err) {
              setError(coreProblemMessage(err, 'Misafir kaydı yazılamadı'));
            }
          })}
        >
          <label className="block space-y-1">
            <FieldLabel>Ad</FieldLabel>
            <Field
              {...guestForm.register('firstName')}
              aria-invalid={Boolean(guestForm.formState.errors.firstName)}
            />
            {guestForm.formState.errors.firstName ? (
              <span className="text-destructive text-[13px]/5">
                {guestForm.formState.errors.firstName.message}
              </span>
            ) : null}
          </label>
          <label className="block space-y-1">
            <FieldLabel>Soyad</FieldLabel>
            <Field
              {...guestForm.register('lastName')}
              aria-invalid={Boolean(guestForm.formState.errors.lastName)}
            />
            {guestForm.formState.errors.lastName ? (
              <span className="text-destructive text-[13px]/5">
                {guestForm.formState.errors.lastName.message}
              </span>
            ) : null}
          </label>
          <label className="block space-y-1">
            <FieldLabel>E-posta</FieldLabel>
            <Field
              type="email"
              {...guestForm.register('email')}
              aria-invalid={Boolean(guestForm.formState.errors.email)}
            />
            {guestForm.formState.errors.email ? (
              <span className="text-destructive text-[13px]/5">
                {guestForm.formState.errors.email.message}
              </span>
            ) : null}
          </label>
          <label className="block space-y-1">
            <FieldLabel>Telefon</FieldLabel>
            <Field {...guestForm.register('phone')} />
          </label>
          <SaveButton disabled={pending}>
            {guestForm.formState.isSubmitting ? 'Yazılıyor…' : 'Misafir kaydı yaz'}
          </SaveButton>
        </form>
      </div>
    </Drawer>
  );
}
