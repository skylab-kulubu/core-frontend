'use client';

import { Button, Notice, Radio, RadioGroup } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useId, useRef, useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { DatePicker } from '@/components/forms/DatePicker';
import {
  membershipsApi,
  type MembershipActor,
  type MembershipMethod,
  type MembershipYear,
  type NewMembership,
} from '@/lib/api/memberships';
import {
  addressAccount,
  ANSWER_WAIT_MS,
  lira,
  membershipProblem,
  METHOD_LABELS,
  nameOr,
  recordLeftOpen,
  standingLine,
  standingRecord,
  yearName,
  type MembershipField,
  type StandingRecord,
} from '@/lib/club-membership';
import { todayInTurkey } from '@/lib/subject-requests';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useNotify } from '@/lib/ui/use-notify';
import { PersonField, ReceiverField, type PickedPerson } from './PersonField';

type Form = {
  query: string;
  picked: PickedPerson | null;
  /** The person has no account: a name and an address in place of the search. */
  noAccount: boolean;
  name: string;
  email: string;
  method: MembershipMethod | null;
  /** Who took the money: stays for the next person. Null: the recorder. */
  receiver: MembershipActor | null;
  /** Null: the current year. */
  seasonId: string | null;
  /** Null: untouched, which is today in the current year. */
  day: string | null;
};

const EMPTY: Form = {
  query: '',
  picked: null,
  noAccount: false,
  name: '',
  email: '',
  method: null,
  receiver: null,
  seasonId: null,
  day: null,
};

/** One payment on its way: asked again after a lost answer, it goes as it was, with its key. */
type Attempt = { entry: NewMembership; key: string; who: string; yearLabel: string };

type Answer =
  | {
      kind: 'standing';
      record: StandingRecord;
      who: string;
      yearLabel: string;
      /** It was written with their address, and core has not put it on the account yet. */
      linking: boolean;
    }
  | { kind: 'account'; person: { id: string; name: string } };

/** Whether the record a person has is not among their account's yet: their card does not show it. */
const isLinking = (personId: string, recordId: string) =>
  membershipsApi.of(personId).then(
    ({ items }) => items.every((item) => item.id !== recordId),
    () => false,
  );

/**
 * "Üye kaydet": finds the person, takes how they paid, and stays open for the next one. core
 * writes a payment once: the button is held while one is on its way, and one whose answer was lost
 * is asked again as it was, with the same key, before anything else can be written. For one
 * `person` (their card) it closes once their payment is written.
 */
export function RecordDrawer({
  open,
  years,
  person: only,
  onClose,
  onRecorded,
  focusAfter,
}: {
  open: boolean;
  /** The years that have begun. */
  years: readonly MembershipYear[];
  /** The one person to record; otherwise they are looked for here, one after the other. */
  person?: PickedPerson;
  onClose: () => void;
  /** A payment was written, or may have been: the lists are to be read again. */
  onRecorded: () => void;
  /** Where focus goes on close instead of the control that opened the drawer. */
  focusAfter?: () => HTMLElement | null;
}) {
  const id = useId();
  const notify = useNotify();
  const blank: Form = only ? { ...EMPTY, picked: only } : EMPTY;
  const [form, setForm] = useState<Form>(blank);
  const [saving, setSaving] = useState(false);
  const [lost, setLost] = useState<Attempt | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [problem, setProblem] = useState<{ message: string; field?: MembershipField } | null>(null);
  const [saved, setSaved] = useState('');
  // Each person starts with fresh fields: the day's box keeps what was typed in it
  const [turn, setTurn] = useState(0);
  const [focus, setFocus] = useState<{ on: string } | null>(null);
  const sending = useRef(false);
  const body = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (focus) body.current?.querySelector<HTMLElement>(focus.on)?.focus();
  }, [focus]);

  const searchId = `${id}-search`;
  const nameId = `${id}-name`;
  const emailId = `${id}-email`;
  const dayId = `${id}-day`;
  const problemId = `${id}-problem`;
  const at = (fieldId: string) => `[id="${fieldId}"]`;

  const current = years.find((year) => year.state === 'current');
  const year = form.seasonId === null ? current : years.find((y) => y.seasonId === form.seasonId);
  const late = year?.state === 'past';
  const today = todayInTurkey();
  const day = form.day ?? (late ? '' : today);
  const locked = saving || lost !== null;
  const who = form.noAccount ? form.name.trim() : (form.picked?.name ?? '');
  const person = form.noAccount ? form.name.trim() && form.email.trim() : form.picked;
  const ready = Boolean(person && form.method && year && day);
  // The receiver stays, so leaving loses nothing of it
  const dirty =
    lost !== null || JSON.stringify({ ...form, receiver: null }) !== JSON.stringify(blank);

  function set(change: Partial<Form>) {
    setForm((now) => ({ ...now, ...change }));
    setAnswer(null);
    setProblem(null);
  }

  function clear() {
    setForm((now) => ({ ...blank, receiver: now.receiver }));
    setLost(null);
    setAnswer(null);
    setProblem(null);
    setTurn((n) => n + 1);
  }

  function leave() {
    clear();
    setSaved('');
    onClose();
  }

  /** On to the next person; with one person alone, done. */
  function next() {
    if (only) {
      leave();
      return;
    }
    clear();
    setFocus({ on: at(searchId) });
  }

  function close() {
    // The payment may be written: the list tells
    if (lost) onRecorded();
    leave();
  }

  async function send(attempt: Attempt, retried: boolean) {
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    setProblem(null);
    setAnswer(null);
    setSaved('');
    try {
      const { membership } = await membershipsApi.record(
        attempt.entry,
        attempt.key,
        AbortSignal.timeout(ANSWER_WAIT_MS),
      );
      onRecorded();
      setLost(null);
      if (membership.state === 'cancelled') {
        // The first try was written, then taken back by someone: a new press is a new payment
        setProblem({
          message: `${attempt.who} kaydedilmişti ama kayıt sonradan iptal edildi; şu an üye değil. Yeniden kaydetmek için Kaydet'e bas.`,
        });
        return;
      }
      // As core wrote it: the fee may have changed since the drawer opened
      const paid = `${lira(membership.amountKurus)} · parayı alan: ${nameOr(membership.receivedBy)}`;
      const done = `${attempt.who} kaydedildi (${attempt.yearLabel}) · ${paid}`;
      if (only) notify.success(done);
      else setSaved(done);
      next();
    } catch (error) {
      if (recordLeftOpen(error, retried)) {
        setLost(attempt);
        return;
      }
      setLost(null);
      const record = standingRecord(error);
      const account = addressAccount(error);
      if (record) {
        // The card still says they are no member
        if (only) onRecorded();
        const { who, yearLabel } = attempt;
        const linking = only ? await isLinking(only.id, record.id) : false;
        setAnswer({ kind: 'standing', record, who, yearLabel, linking });
        return;
      }
      if (account) {
        setAnswer({ kind: 'account', person: account });
        return;
      }
      const why = membershipProblem(error, 'Kaydedilemedi. Yeniden dene.');
      setProblem(why);
      const field = { name: nameId, email: emailId, receivedOn: dayId }[why.field as string];
      if (field) setFocus({ on: at(field) });
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  function save(account?: { id: string; name: string }) {
    if (lost) {
      void send(lost, true);
      return;
    }
    if (!ready || !year || !form.method) return;
    const userId = account?.id ?? (form.noAccount ? undefined : form.picked?.id);
    const entry: NewMembership = {
      seasonId: year.seasonId,
      ...(userId ? { userId } : { name: form.name.trim(), email: form.email.trim() }),
      method: form.method,
      ...(form.receiver ? { receivedBy: form.receiver.id } : {}),
      // Untouched, the day is core's today
      ...(form.day !== null ? { receivedOn: form.day } : {}),
    };
    void send(
      {
        entry,
        key: crypto.randomUUID(),
        who: account?.name ?? who,
        yearLabel: yearName(year),
      },
      false,
    );
  }

  const invalid = (field: MembershipField) => problem?.field === field;
  const about = (field: MembershipField) => (invalid(field) ? problemId : undefined);

  return (
    <Drawer
      open={open}
      // The answer belongs here: it is waited for, ANSWER_WAIT_MS at most
      onClose={() => {
        if (!sending.current) close();
      }}
      title="Üye kaydet"
      dirty={dirty && !saving}
      dirtyQuestion={
        lost
          ? { title: `${lost.who} kaydedilmiş olabilir. Kapatılsın mı?`, actionLabel: 'Kapat' }
          : undefined
      }
      finalFocus={focusAfter}
    >
      <form
        ref={body}
        className="space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div role="status">
          {saved ? <p className="text-success text-sm font-medium">{saved}</p> : null}
        </div>
        {form.noAccount ? (
          <div className="space-y-3">
            <label className="block space-y-1">
              <FieldLabel>Ad soyad</FieldLabel>
              <Field
                id={nameId}
                autoComplete="off"
                value={form.name}
                disabled={locked}
                aria-invalid={invalid('name')}
                aria-describedby={about('name')}
                onChange={(event) => set({ name: event.target.value })}
              />
            </label>
            <label className="block space-y-1">
              <FieldLabel>E-posta</FieldLabel>
              <Field
                id={emailId}
                type="email"
                autoComplete="off"
                value={form.email}
                disabled={locked}
                aria-invalid={invalid('email')}
                aria-describedby={about('email')}
                onChange={(event) => set({ email: event.target.value })}
              />
            </label>
            <Button
              className={BUTTON_TEXT}
              size="sm"
              disabled={locked}
              onClick={() => {
                set({ noAccount: false });
                setFocus({ on: at(searchId) });
              }}
            >
              Hesabı var
            </Button>
          </div>
        ) : (
          <PersonField
            inputId={searchId}
            query={form.query}
            onQuery={(query) => set({ query })}
            picked={form.picked}
            onPick={(picked) => {
              set({ picked: picked && { id: picked.id, name: picked.name, email: picked.email } });
              setFocus({ on: picked ? '[role="radio"]' : at(searchId) });
            }}
            onNoAccount={() => {
              const typed = form.query.trim();
              const address = typed.includes('@');
              set({
                noAccount: true,
                name: form.name || (address ? '' : typed),
                email: form.email || (address ? typed : ''),
              });
              setFocus({ on: at(nameId) });
            }}
            fixed={Boolean(only)}
            disabled={locked}
          />
        )}
        <div className="space-y-2">
          <span id={`${id}-method`} className="block">
            <FieldLabel>{year ? `Ödeme (${lira(year.feeKurus)})` : 'Ödeme'}</FieldLabel>
          </span>
          <RadioGroup
            className="flex-row gap-6"
            aria-labelledby={`${id}-method`}
            value={form.method}
            disabled={locked}
            onValueChange={(value: unknown) => set({ method: value as MembershipMethod })}
          >
            {(Object.keys(METHOD_LABELS) as MembershipMethod[]).map((method) => (
              <Radio key={method} value={method} label={METHOD_LABELS[method]} />
            ))}
          </RadioGroup>
        </div>
        <ReceiverField
          receiver={form.receiver}
          onChange={(receiver) => set({ receiver })}
          invalid={invalid('receivedBy')}
          describedBy={about('receivedBy')}
          disabled={locked}
        />
        {years.some((one) => one.state !== 'current') ? (
          <label className="block space-y-1">
            <FieldLabel>Yıl</FieldLabel>
            <Select
              value={year?.seasonId ?? ''}
              disabled={locked}
              aria-describedby={late ? `${id}-late` : undefined}
              onChange={(event) => {
                const chosen = event.target.value;
                // The day was of the other year
                set({
                  seasonId: !chosen || chosen === current?.seasonId ? null : chosen,
                  day: null,
                });
              }}
            >
              {current ? null : <option value="">Yıl seç</option>}
              {years.map((one) => (
                <option key={one.seasonId} value={one.seasonId}>
                  {yearName(one)}
                </option>
              ))}
            </Select>
            {late ? (
              <span id={`${id}-late`} className={`text-muted-foreground block ${TEXT_SECONDARY}`}>
                Yalnız geç yazılan ödeme için
              </span>
            ) : null}
          </label>
        ) : null}
        {year ? (
          <fieldset
            className="min-w-0"
            disabled={locked}
            onKeyDown={(event) => {
              // A half-typed day reads as the one before it until the field is left
              if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
                event.preventDefault();
              }
            }}
          >
            <DatePicker
              key={`${year.seasonId} ${turn}`}
              id={dayId}
              mode="date"
              label={late ? 'Para hangi gün alındı?' : 'Gün'}
              value={day}
              min={year.startsOn}
              max={late ? year.endsOn : today}
              aria-describedby={about('receivedOn')}
              onChange={(value) => set({ day: value })}
            />
          </fieldset>
        ) : null}
        {answer?.kind === 'standing' ? (
          <Notice
            role="alert"
            tone="warning"
            title={
              answer.linking
                ? 'Bu kişinin kaydı var; hesabına bağlanıyor.'
                : `${answer.record.name || answer.who} zaten üye`
            }
            action={
              <Button className={BUTTON_TEXT} size="sm" onClick={next}>
                {only ? 'Kapat' : 'Sıradaki kişi'}
              </Button>
            }
          >
            {answer.yearLabel} · {standingLine(answer.record)}. Yeni kayıt yazılmadı.
          </Notice>
        ) : null}
        {answer?.kind === 'account' ? (
          <Notice
            role="alert"
            tone="warning"
            title={`Bu adresin hesabı var: ${answer.person.name}`}
            action={
              <Button
                className={BUTTON_TEXT}
                size="sm"
                onClick={() => {
                  const { person: owner } = answer;
                  save(owner);
                  setForm((now) => ({
                    ...now,
                    noAccount: false,
                    picked: { ...owner, email: '' },
                    name: '',
                    email: '',
                  }));
                }}
              >
                Üyeliği ona işle
              </Button>
            }
          >
            Kayıt yazılmadı.
          </Notice>
        ) : null}
        {lost && !saving ? (
          <Notice
            role="alert"
            tone="warning"
            title="Kaydedildiği belli değil"
            action={
              <Button
                className={BUTTON_TEXT}
                size="sm"
                onClick={() => {
                  onRecorded();
                  next();
                }}
              >
                Vazgeç
              </Button>
            }
          >
            Yanıt gelmedi; {lost.who} kaydedilmiş olabilir. Yeniden dene, ikinci kayıt oluşmaz.
            {only ? 'Vazgeçersen karttan denetle.' : 'Vazgeçersen listeden denetle.'}
          </Notice>
        ) : null}
        {problem ? <DrawerProblem id={problemId}>{problem.message}</DrawerProblem> : null}
        <SaveButton
          className="w-full sm:w-auto"
          focusableWhenDisabled
          pending={saving}
          disabled={saving || (!lost && !ready)}
        >
          {lost ? 'Yeniden dene' : 'Kaydet'}
        </SaveButton>
      </form>
    </Drawer>
  );
}
