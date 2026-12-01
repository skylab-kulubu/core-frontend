'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { LoadError } from '@/components/chrome/LoadError';
import { PickerDrawer } from '@/components/chrome/PickerDrawer';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { StateCard } from '@/components/chrome/StateCard';
import { AccountSecurity } from '@/components/identity/AccountSecurity';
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
import { isPrivileged } from '@/lib/auth/groups';
import { pickerMatch } from '@/lib/picker';
import { useAppCan } from '@/lib/use-app-can';
import { useAuth } from '@/context/AuthContext';
import { appName, appRoleName } from '@/lib/role-labels';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';

export default function UserDetailPage() {
  const params = useParams<{ id: string }>();
  const { user } = useAuth();
  // core's capabilities decide the buttons (a DK member reads, writes nothing);
  // the group rule stands in only when they cannot be read
  const can = useAppCan(isPrivileged(user?.groups ?? []));
  const canWrite = can('user.write');
  const canAddGroup = can('group.write');
  // The Keycloak account (core docs/user-accounts.md): whoever reads the full card
  const canReadAccount = can('user.readFull');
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

  async function load() {
    try {
      setCard(await identityApi.getUser(params.id));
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
  const name = `${card.firstName ?? ''} ${card.lastName ?? ''}`.trim() || card.email;
  const cardId = card.id;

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

  const removeRole = canWrite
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
        onLogout={canWrite ? askLogout : undefined}
        wideSections={
          !canReadAccount ? null : account ? (
            <AccountSecurity
              account={account}
              personName={name}
              onChanged={async () => {
                await Promise.all([loadAccount(), load()]);
              }}
            />
          ) : accountError ? (
            <CardSection title="Hesap ve güvenlik">
              <LoadError title={accountError} onRetry={loadAccount} />
            </CardSection>
          ) : (
            <CardSection title="Hesap ve güvenlik">
              <p className="text-subtle-foreground text-sm">Yükleniyor…</p>
            </CardSection>
          )
        }
      />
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
