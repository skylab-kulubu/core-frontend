'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Notice } from '@skylab-kulubu/skylcn-ui';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { LoadError } from '@/components/chrome/LoadError';
import { PickerDrawer } from '@/components/chrome/PickerDrawer';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useAccountCommands } from '@/components/identity/AccountCommands';
import { AccountHistory, AccountSecurity } from '@/components/identity/AccountSecurity';
import { PersonAccessHistory } from '@/components/identity/PersonAccessHistory';
import { PersonTickets } from '@/components/identity/PersonTickets';
import { CardSection, UserCardView } from '@/components/identity/UserCardView';
import { useMemberAdd } from '@/components/identity/use-member-add';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import {
  identityApi,
  type ClientRole,
  type Group,
  type UserCard,
  type UserProfilePatch,
} from '@/lib/api/identity';
import { userAccountApi, type UserAccount } from '@/lib/api/user-account';
import { coreProblemMessage } from '@/lib/core-problems';
import { isAdmin, isAdminOrYk, isPrivileged } from '@/lib/auth/groups';
import { personTabFrom, personTabHref } from '@/lib/person-tabs';
import { pickerMatch } from '@/lib/picker';
import { useAnyTeamCan, useAppCan } from '@/lib/use-app-can';
import { useAuth } from '@/context/AuthContext';
import { appName, appRoleName } from '@/lib/role-labels';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';
import { PersonMembership } from './_parts/PersonMembership';

export default function UserDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const { user } = useAuth();
  // core's capabilities decide the buttons (a DK member reads, writes nothing);
  // the group rule stands in only when they cannot be read
  // Every Privileged member (DK too) reads; ADMIN and YK write: the group rule core's
  // decisions stand in for only when they cannot be read
  const can = useAppCan(isPrivileged(user?.groups ?? []));
  const write = useAppCan(isAdminOrYk(user?.groups ?? []));
  const canWrite = write('user.write');
  const canAddGroup = write('group.write');
  // The Keycloak account (core docs/user-accounts.md): whoever reads the full card
  const canReadAccount = can('user.readFull');
  // The person's Tickets: whoever reads Tickets in some team scope (ADMIN, YK, DK, a Leader);
  // core answers only the Events the reader may read
  const canReadTickets = useAnyTeamCan()('ticket.read');
  // Only on core's word: no group stands in for its audit role
  const canReadAudit = useAppCan(false)('audit.read');
  const canReadMembership = useAppCan(false)('membership.read');
  const [cardVersion, setCardVersion] = useState(0);
  const [card, setCard] = useState<UserCard | null>(null);
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupQuery, setGroupQuery] = useState('');
  const [groups, setGroups] = useState<Group[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerFailed, setPickerFailed] = useState(false);
  // A refused profile save (403 included) shows at the profile's Kaydet; `error` replaces the card when it cannot load
  const [actionError, setActionError] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const memberAdd = useMemberAdd();
  const personName = card
    ? `${card.firstName ?? ''} ${card.lastName ?? ''}`.trim() || card.email
    : '';
  const accountCommands = useAccountCommands({
    // Only whoever reads the full card acts on the account
    account: canReadAccount ? account : null,
    personName,
    onChanged: async () => {
      await Promise.all([loadAccount(), load()]);
    },
  });

  async function load() {
    try {
      setCard(await identityApi.getUser(params.id));
      setCardVersion((version) => version + 1);
      setError(null);
    } catch (err) {
      setError(coreProblemMessage(err, 'Yüklenemedi'));
    }
  }

  async function loadAccount() {
    try {
      setAccount(await userAccountApi.get(params.id));
      setAccountError(null);
    } catch (err) {
      setAccountError(coreProblemMessage(err, 'Hesap bilgileri yüklenemedi'));
    }
  }

  useEffect(() => {
    void load();
  }, [params.id]);

  useEffect(() => {
    if (canReadAccount) void loadAccount();
  }, [params.id, canReadAccount]);

  /** Runs a change on the card: says it went through, or why it did not; true when it did. */
  async function change(action: () => Promise<unknown>, done: string, failed: string) {
    setActionError(null);
    try {
      await action();
    } catch (err) {
      setActionError(coreProblemMessage(err, failed));
      return false;
    }
    notify.success(done);
    await load();
    return true;
  }

  async function openGroups() {
    setGroupQuery('');
    setPickError(null);
    setGroupOpen(true);
    setPickerLoading(true);
    try {
      setGroups(await identityApi.listGroups());
      setPickerFailed(false);
    } catch {
      setPickerFailed(true);
    } finally {
      setPickerLoading(false);
    }
  }

  const groupOptions = useMemo(() => {
    const have = new Set((card?.groups ?? []).map((g) => g.id));
    return groups
      .filter((g) => !have.has(g.id) && pickerMatch(groupQuery, g.path, g.name))
      .map((g) => ({ id: g.id, title: g.path, subtitle: g.name }));
  }, [groups, card, groupQuery]);

  useChromeCrumbName(
    `/users/${params.id}`,
    // The browser tab and history keep this: a name, never the e-mail address
    card ? `${card.firstName ?? ''} ${card.lastName ?? ''}`.trim() || 'Kişi' : null,
  );

  if (error) {
    return <LoadError title={error} onRetry={load} />;
  }
  if (!card) return <PageSkeleton variant="detail" />;
  const name = personName;
  const cardId = card.id;
  // The account tabs show for whoever reads the full card, as the account section did
  const tab = personTabFrom(search?.get('tab'), [
    'genel',
    'gruplar',
    ...(canReadTickets ? (['biletler'] as const) : []),
    ...(canReadAccount ? (['hesap', 'girisler'] as const) : []),
  ]);
  // The status, the lock and the account commands: only for whoever reads the full card
  const activeAccount = canReadAccount && account?.status === 'active' ? account : null;
  // core lets ADMIN alone end a privileged person's sessions and take their direct role, a
  // service account's role too. What the reader may do comes with the account, so the commands
  // wait for it (an account that cannot be read hides nothing)
  const accountSettled = !canReadAccount || accountError !== null || account !== null;
  const refused = accountError === null ? activeAccount?.can.reason : undefined;
  const canLogout = canWrite && accountSettled && refused !== 'privileged_target';
  const canRemoveRole =
    canWrite &&
    accountSettled &&
    refused !== 'privileged_target' &&
    // core gives this reason to ADMIN too, whom it still lets change the role
    (refused !== 'service_account' || isAdmin(user?.groups ?? []));
  const accountPending = (title: string) =>
    accountError ? (
      <CardSection title={title}>
        <LoadError title={accountError} onRetry={loadAccount} />
      </CardSection>
    ) : (
      <CardSection title={title}>
        <p className="text-subtle-foreground text-sm">Yükleniyor…</p>
      </CardSection>
    );

  function askLogout() {
    confirm({
      title: `${name} için bütün oturumlar kapatılsın mı?`,
      description: 'Kişi açık olduğu her yerden çıkış yapar ve yeniden giriş yapması gerekir.',
      actionLabel: 'Oturumları kapat',
      onConfirm: async () => {
        await identityApi.logoutUser(cardId);
        notify.success('Oturumlar kapatıldı');
      },
      failure: 'Oturumlar kapatılamadı',
    });
  }

  const removeRole = canRemoveRole
    ? (role: ClientRole) =>
        confirm({
          title: `${appRoleName(role.clientId, role.role)} rolü ${name} kişisinden kaldırılsın mı?`,
          description: `${appName(role.clientId)} uygulamasında bu rolün verdiği yetkiler gider. Kişi bu yetkiyi sürdürecekse önce rolü taşıyan gruba ekle.`,
          actionLabel: 'Rolü kaldır',
          onConfirm: async () => {
            await identityApi.removeExtraRole(cardId, role);
            notify.success('Rol kaldırıldı');
            await load();
          },
          failure: 'Rol kaldırılamadı',
        })
    : undefined;

  const saveProfile = canWrite
    ? (patch: UserProfilePatch) =>
        change(
          () => identityApi.updateUser(cardId, patch),
          'Profil kaydedildi',
          'Profil kaydedilemedi',
        )
    : undefined;

  return (
    <div className="space-y-6">
      <UserCardView
        profileError={actionError}
        card={card}
        canEditProfile={canWrite}
        canReadFull={can('user.readFull')}
        onSaveProfile={saveProfile}
        onAddGroup={canAddGroup ? () => void openGroups() : undefined}
        onRemoveRole={removeRole}
        onLogout={canLogout ? askLogout : undefined}
        tab={tab}
        onOpenTab={(next) => router.push(personTabHref(cardId, next))}
        status={
          activeAccount ? (
            !activeAccount.enabled ? (
              <StatusChip kind="passive" label="Oturum açamaz" />
            ) : activeAccount.lockout.locked ? (
              <StatusChip kind="pending" label="Geçici kilitli" />
            ) : (
              <StatusChip kind="active" label="Oturum açabilir" />
            )
          ) : null
        }
        menuItems={accountCommands.items}
        commandError={accountCommands.error}
        notices={
          activeAccount?.lockout.locked ? (
            <Notice
              tone="warning"
              title="Hesap geçici kilitli"
              action={
                accountCommands.unlock ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className={BUTTON_TEXT}
                    onClick={accountCommands.unlock}
                  >
                    Kilidi aç
                  </Button>
                ) : undefined
              }
            >
              {activeAccount.lockout.failures} hatalı oturum açma denemesi
            </Notice>
          ) : undefined
        }
        account={
          !canReadAccount ? undefined : account ? (
            <AccountSecurity
              account={account}
              onChanged={async () => {
                await Promise.all([loadAccount(), load()]);
              }}
            />
          ) : (
            accountPending('Hesap ve güvenlik')
          )
        }
        tickets={canReadTickets ? <PersonTickets userId={cardId} email={card.email} /> : undefined}
        membership={
          canReadMembership ? (
            <PersonMembership key={cardId} person={{ id: cardId, name, email: card.email }} />
          ) : undefined
        }
        accessHistory={
          canReadAudit ? <PersonAccessHistory userId={cardId} version={cardVersion} /> : undefined
        }
        history={
          !canReadAccount ? undefined : account ? (
            <AccountHistory account={account} />
          ) : (
            accountPending('Oturum geçmişi')
          )
        }
      />
      {accountCommands.dialogs}
      {confirmDialog}
      {canAddGroup ? (
        <PickerDrawer
          open={groupOpen}
          onClose={() => {
            memberAdd.cancel();
            setGroupOpen(false);
          }}
          title="Grup ekle"
          query={groupQuery}
          onQuery={setGroupQuery}
          placeholder="Grup yolu veya adı"
          loading={pickerLoading}
          failed={pickerFailed}
          options={groupOptions}
          emptyMessage="Grup yok"
          error={pickError}
          onPick={async (groupId) => {
            setPickError(null);
            try {
              await memberAdd.add({
                groupId,
                userId: card.id,
                personName: name,
                personEmail: card.email,
                groupName: groups.find((g) => g.id === groupId)?.name ?? groupId,
                failure: 'Gruba eklenemedi',
                onAdded: async () => {
                  setGroupOpen(false);
                  notify.success('Gruba eklendi');
                  await load();
                },
              });
            } catch (err) {
              setPickError(coreProblemMessage(err, 'Gruba eklenemedi'));
            }
          }}
        >
          {memberAdd.dialog}
        </PickerDrawer>
      ) : null}
    </div>
  );
}
