'use client';

import { Badge, Button, Card, Notice, TabsNav } from '@skylab-kulubu/skylcn-ui';
import { ChevronRight, LogOut, Pencil, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Avatar } from '@/components/chrome/Avatar';
import { Command, CommandBar, CommandMenu } from '@/components/chrome/object-page/CommandBar';
import type { ClientRole, UserCard, UserProfilePatch } from '@/lib/api/identity';
import { PERSON_TABS, personTabHref, type PersonTab } from '@/lib/person-tabs';
import { roleKey } from '@/lib/picker';
import { profilePictureSrc } from '@/lib/profile-picture';
import { appName, appRoleName, groupPlainName, roleName } from '@/lib/role-labels';
import { rolesByApp } from '@/lib/user-directory';
import { UserProfileForm } from './UserProfileForm';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

type UserCardViewProps = {
  card: UserCard;
  canEditProfile?: boolean;
  canReadFull?: boolean;
  /** Saves the profile; false keeps the form open with what was typed. */
  onSaveProfile?: (patch: UserProfilePatch) => boolean | void | Promise<boolean | void>;
  /** Why the last profile save was refused, said beside its Kaydet. */
  profileError?: string | null;
  onAddGroup?: () => void;
  onRemoveRole?: (role: ClientRole) => void;
  onLogout?: () => void;
  /** The open tab; Genel when left out. */
  tab?: PersonTab;
  /** Opens a tab from inside the card: Düzenle on another tab opens Genel, where the profile is. */
  onOpenTab?: (tab: PersonTab) => void;
  /** Beside the name, such as whether the person can sign in. */
  status?: ReactNode;
  /** The commands used less often, behind Diğer in the command bar. */
  menuItems?: ReactNode[];
  /** Why the last command did not go through, said under the command bar. */
  commandError?: string | null;
  /** More notes that ask for attention on Genel, such as a locked account. */
  notices?: ReactNode;
  /** The Hesap ve güvenlik tab; no tab without it. */
  account?: ReactNode;
  /** The Oturum geçmişi tab; no tab without it. */
  history?: ReactNode;
  /** The Biletler tab (the person's Tickets); no tab without it. */
  tickets?: ReactNode;
  /** Üyelik, on Genel (the person's yearly club membership). */
  membership?: ReactNode;
  /** Yetki geçmişi, under the groups and the roles. */
  accessHistory?: ReactNode;
};

/** One subject of the person card: a titled card with its own actions. */
export function CardSection({
  id,
  title,
  count,
  actions,
  className,
  children,
}: {
  id?: string;
  title: string;
  count?: number;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card id={id} className={`space-y-3 p-4 ${className ?? ''}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-foreground text-sm font-semibold">
          {title}
          {count !== undefined ? (
            <span className="text-subtle-foreground ml-1 font-normal tabular-nums">{count}</span>
          ) : null}
        </h2>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </Card>
  );
}

function facts(card: UserCard, canReadFull?: boolean): { label: string; value: string }[] {
  const dash = (value?: string) => (value ?? '').trim() || '—';
  const rows = [
    { label: 'Üniversite', value: dash(card.university) },
    { label: 'Fakülte', value: dash(card.faculty) },
    { label: 'Bölüm', value: dash(card.department) },
    { label: 'LinkedIn', value: dash(card.linkedin) },
  ];
  if (canReadFull) rows.push({ label: 'Telefon', value: dash(card.phone) });
  if (card.studentCardUid) rows.push({ label: 'Öğrenci kartı UID', value: card.studentCardUid });
  return rows;
}

function Facts({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <dl className="grid grid-cols-[minmax(6rem,9rem)_minmax(0,1fr)] content-start gap-x-4 gap-y-2 text-sm">
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="text-secondary-foreground truncate">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A Group as its name ("GECEKODU · Lider"), its path only in the tooltip. */
function GroupName({
  group,
}: {
  group: { name: string; path: string; attributes?: Record<string, string> };
}) {
  const { title, detail } = groupPlainName(group);
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-sm" title={group.path}>
      <span className="text-foreground-strong truncate font-medium">{title}</span>
      {detail ? <span className="text-muted-foreground shrink-0">· {detail}</span> : null}
    </span>
  );
}

function GroupList({ card }: { card: UserCard }) {
  const groups = card.groups ?? [];
  if (!groups.length) return <p className="text-subtle-foreground text-sm">Grup yok</p>;
  return (
    <ul className="divide-border-subtle divide-y">
      {groups.map((group) => (
        <li key={group.id}>
          <Link
            href={`/groups/${encodeURIComponent(group.id)}`}
            className="hover:bg-accent group/row -mx-2 flex items-center gap-2 rounded-md px-2 py-2"
          >
            <GroupName group={group} />
            <ChevronRight className="text-muted-foreground group-hover/row:text-skylab-300 ml-auto size-4 shrink-0" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function RoleList({
  card,
  onRemoveRole,
}: {
  card: UserCard;
  onRemoveRole?: (role: ClientRole) => void;
}) {
  const inherited = rolesByApp(card.inheritedRoles ?? []);
  const extra = card.extraRoles ?? [];
  return (
    <div className="space-y-4">
      {inherited.length ? (
        <ul aria-label="Gruptan gelen roller" className="space-y-2">
          {inherited.map((entry) => (
            <li key={entry.app} className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted-foreground w-24 shrink-0 text-[13px]/5">
                {appName(entry.app)}
              </span>
              {entry.roles.map((role) => (
                <Badge key={role} tone="neutral" className="text-xs" title={role}>
                  {roleName(role, entry.app)}
                </Badge>
              ))}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-subtle-foreground text-sm">Gruptan gelen rol yok</p>
      )}
      {extra.length ? (
        <Notice tone="warning" title={`Kişiye verilmiş rol: ${extra.length}`}>
          <ul aria-label="Kişiye verilmiş roller" className="mt-2 space-y-1.5">
            {extra.map((role) => (
              <li key={roleKey(role)} className="flex items-center gap-2">
                <span className="text-muted-foreground w-24 shrink-0 text-[13px]/5">
                  {appName(role.clientId)}
                </span>
                <Badge tone="warning" className="text-xs" title={role.role}>
                  {roleName(role.role, role.clientId)}
                </Badge>
                {onRemoveRole ? (
                  <Button
                    size="xs"
                    variant="ghost"
                    className={`ml-auto ${BUTTON_TEXT}`}
                    onClick={() => onRemoveRole(role)}
                  >
                    <X className="size-3.5" />
                    Kaldır
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
    </div>
  );
}

function GroupNames({ card }: { card: UserCard }) {
  const groups = card.groups ?? [];
  if (!groups.length) return <p className="text-subtle-foreground text-sm">Grup yok</p>;
  return (
    <ul className="flex flex-col gap-1">
      {groups.map((group) => {
        const { title, detail } = groupPlainName(group);
        return (
          <li key={group.id}>
            <Link
              href={`/groups/${encodeURIComponent(group.id)}`}
              title={group.path}
              className="hover:bg-accent -mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-sm"
            >
              <span className="text-foreground truncate">{title}</span>
              {detail ? (
                <span className={`text-muted-foreground shrink-0 ${TEXT_SECONDARY}`}>{detail}</span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Header({ card, status }: { card: UserCard; status?: ReactNode }) {
  const name = `${card.firstName ?? ''} ${card.lastName ?? ''}`.trim() || card.email;
  const facts = [card.email, card.skyNumber, card.schoolEmail].filter(Boolean) as string[];
  return (
    <div className="flex items-center gap-4">
      <Avatar name={name} email={card.email} src={profilePictureSrc(card)} size="lg" />
      <div className="min-w-0 flex-1">
        <h1 className="text-foreground-strong truncate text-2xl font-semibold">{name}</h1>
        <p className={`text-secondary-foreground flex flex-wrap gap-x-1.5 ${TEXT_SECONDARY}`}>
          {/* The dot ends the fact before it, so a wrapped line never starts with one */}
          {facts.map((fact, index) => (
            <span key={fact} className="min-w-0 truncate">
              {fact}
              {index < facts.length - 1 ? (
                <span aria-hidden="true" className="ml-1.5">
                  ·
                </span>
              ) : null}
            </span>
          ))}
        </p>
      </div>
      {status ? <div className="ml-auto shrink-0">{status}</div> : null}
    </div>
  );
}

/**
 * The person card: who, the commands, then tabs. Genel holds what asks for attention
 * (a direct role, a lock), the profile and the groups by name; Gruplar ve yetkiler the
 * full group paths and the roles; Hesap ve güvenlik and Oturum geçmişi come from the
 * account (`account`, `history`) for whoever may read it.
 */
export function UserCardView(props: UserCardViewProps) {
  const {
    card,
    canEditProfile,
    canReadFull,
    onSaveProfile,
    onAddGroup,
    onRemoveRole,
    onLogout,
    tab = 'genel',
    onOpenTab,
    status,
    menuItems = [],
    commandError,
    notices,
    account,
    history,
    tickets,
    membership,
    accessHistory,
    profileError,
  } = props;
  const [editing, setEditing] = useState(false);
  const groups = card.groups ?? [];
  const extra = card.extraRoles ?? [];
  const tabs = PERSON_TABS.filter(
    (entry) =>
      (entry.id !== 'hesap' || account !== undefined) &&
      (entry.id !== 'girisler' || history !== undefined) &&
      (entry.id !== 'biletler' || tickets !== undefined),
  );
  const open = tabs.some((entry) => entry.id === tab) ? tab : 'genel';
  const save = onSaveProfile
    ? async (patch: UserProfilePatch) => {
        // A refused save keeps the form and what was typed; the reason shows at Kaydet
        if ((await onSaveProfile(patch)) !== false) setEditing(false);
      }
    : undefined;
  const hasCommands = (canEditProfile && !editing) || onLogout || menuItems.length > 0;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-3">
        <Header card={card} status={status} />
        {hasCommands ? (
          <CommandBar label="Kişi komutları">
            {canEditProfile && !editing ? (
              <Command
                icon={Pencil}
                label="Düzenle"
                onClick={() => {
                  setEditing(true);
                  if (open !== 'genel') onOpenTab?.('genel');
                }}
              />
            ) : null}
            {onLogout ? (
              <Command icon={LogOut} label="Oturumları kapat" onClick={onLogout} />
            ) : null}
            <CommandMenu items={menuItems} />
          </CommandBar>
        ) : null}
        {commandError ? (
          <p role="alert" className="text-destructive text-sm">
            {commandError}
          </p>
        ) : null}
      </header>
      <TabsNav
        aria-label="Kişi"
        items={tabs.map((entry) => ({
          href: personTabHref(card.id, entry.id),
          label: entry.label,
        }))}
        activeHref={personTabHref(card.id, open)}
      />
      {open === 'genel' ? (
        <>
          {extra.length || notices ? (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {notices}
              {extra.length ? (
                <Notice
                  tone="warning"
                  title="Kişiye verilmiş rol"
                  action={
                    <Button
                      size="sm"
                      variant="outline"
                      className={BUTTON_TEXT}
                      render={<Link href={personTabHref(card.id, 'gruplar')} />}
                    >
                      Yetkilere bak
                    </Button>
                  }
                >
                  {extra.map((role) => appRoleName(role.clientId, role.role)).join(', ')}
                </Notice>
              ) : null}
            </div>
          ) : null}
          {/* One column of minmax(0, 1fr) on a phone: an auto column grows to its widest
              line and pushed the page sideways at 375px */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <CardSection title="Profil" className="min-w-0 self-start">
              {editing && canEditProfile ? (
                <UserProfileForm
                  card={card}
                  onSave={save}
                  error={profileError}
                  className="grid gap-3"
                >
                  <Button
                    className={BUTTON_TEXT}
                    size="sm"
                    variant="ghost"
                    type="button"
                    onClick={() => setEditing(false)}
                  >
                    Vazgeç
                  </Button>
                </UserProfileForm>
              ) : (
                <Facts rows={facts(card, canReadFull)} />
              )}
            </CardSection>
            <CardSection title="Gruplar" count={groups.length} className="min-w-0 self-start">
              <GroupNames card={card} />
            </CardSection>
            {membership}
          </div>
        </>
      ) : null}
      {open === 'gruplar' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <CardSection
            id="gruplar"
            title="Gruplar"
            count={groups.length}
            className="min-w-0 self-start"
            actions={
              onAddGroup ? (
                <Button className={BUTTON_TEXT} size="xs" variant="outline" onClick={onAddGroup}>
                  <Plus className="size-3.5" />
                  Grup ekle
                </Button>
              ) : null
            }
          >
            <GroupList card={card} />
          </CardSection>
          <CardSection
            id="yetkiler"
            title="Yetkiler"
            count={(card.inheritedRoles ?? []).length}
            className="min-w-0 self-start"
          >
            <RoleList card={card} onRemoveRole={onRemoveRole} />
          </CardSection>
          {accessHistory ? (
            <div className="min-w-0 empty:hidden lg:col-span-2">{accessHistory}</div>
          ) : null}
        </div>
      ) : null}
      {open === 'biletler' ? tickets : null}
      {open === 'hesap' ? account : null}
      {open === 'girisler' ? history : null}
    </div>
  );
}
