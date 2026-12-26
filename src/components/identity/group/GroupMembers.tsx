'use client';

import {
  Button,
  DataListTitle,
  MenuItem,
  MenuLinkItem,
  cn,
  useToast,
  type DataListColumn,
} from '@skylab-kulubu/skylcn-ui';
import { DataList } from '@/components/chrome/DataList';
import { Mail, UserMinus, UserPlus, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '@/components/chrome/Avatar';
import { ColumnPicker, useColumnChoice, type ColumnChoice } from '@/components/chrome/ColumnPicker';
import {
  ListBody,
  ListPager,
  RowMenu,
  SelectionBar,
  selectionColumn,
  useListFitsScreen,
  useRowSelection,
} from '@/components/chrome/ListPage';
import { ListToolbar, type ListView } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState } from '@/components/chrome/PageState';
import { PickerDrawer, type PickerOption } from '@/components/chrome/PickerDrawer';
import { StatusChip } from '@/components/chrome/StatusChip';
import { GroupInvitations } from '@/components/identity/group/GroupInvitations';
import { useGroupWorkspace } from '@/components/identity/group/GroupWorkspace';
import { InviteDrawer } from '@/components/identity/group/InviteDrawer';
import { useTeamInvitations } from '@/components/identity/group/use-team-invitations';
import {
  UNVERIFIED_ADD_ACTION,
  UNVERIFIED_MARK,
  unverifiedAddText,
  unverifiedBatchText,
  warnsUnverified,
} from '@/components/identity/use-member-add';
import {
  MEMBER_CANDIDATE_HINT,
  MEMBER_CANDIDATE_MIN,
  usePickerSearch,
} from '@/components/identity/use-person-search';
import { useAuth } from '@/context/AuthContext';
import { identityApi, type Person } from '@/lib/api/identity';
import { isLeaderGroupPath } from '@/lib/auth/groups';
import { coreProblemMessage } from '@/lib/core-problems';
import { memberSourceLabel } from '@/lib/group-members';
import {
  addedDates,
  groupCalled,
  memberRole,
  memberRoleLabel,
  personName,
  sortMembers,
  termsByPerson,
  type MemberRole,
} from '@/lib/group-page';
import { matchesQuery, paginateRows } from '@/lib/list-query';
import { endLabel, statusKind, statusLabel } from '@/lib/management-terms';
import { mapLimit } from '@/lib/map-limit';
import {
  isOut,
  REMOVALS_AT_ONCE,
  refusalSummary,
  removalProblem,
  removalQuestion,
  removeEach,
} from '@/lib/member-removal';
import { profilePictureSrc } from '@/lib/profile-picture';
import { looksLikeAddress } from '@/lib/team-invitations';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useAddressFreeParams } from '@/lib/ui/use-address-free-params';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useListParams } from '@/lib/ui/use-list-params';
import { useNotify } from '@/lib/ui/use-notify';

/**
 * The Groups with a removal still running, kept past the page: after a stalled question, or a trip
 * to another page, a second round would ask core for the same people again.
 */
const removingIn = new Set<string>();

/** core refused some of the confirmed people; the message says who and why. */
class MembersRefused extends Error {}

/** No active account matched, and core takes no e-mail invitation here: the person signs up first. */
const NO_CANDIDATE = "Kullanıcı yok. Kişinin önce my.yildizskylab.com'dan kaydolması gerekir.";

/** How many member checks (and address reads) run at once for a selection. */
const CHECKS_AT_ONCE = 3;

type MemberView = 'all' | 'leaders' | 'members' | 'unpaid' | 'invitations';

const COLUMNS: readonly ColumnChoice[] = [
  { id: 'name', label: 'Ad', fixed: true },
  { id: 'role', label: 'Rol' },
  { id: 'from', label: 'Nereden' },
  { id: 'term', label: 'Görev sonu' },
  { id: 'added', label: 'Eklendi' },
  { id: 'actions', label: 'Eylemler', fixed: true },
];

/** An address member-candidates masked (a***@example.com): the query was no whole address. */
function masked(email: string): boolean {
  return email.includes('***');
}

function shortDay(iso: string): string {
  return new Date(iso).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Europe/Istanbul',
  });
}

/**
 * The question before adding `people` when core warned of the ones in
 * `unverified` (id → the address to check). The description is left out when
 * none of them is unverified, as for a retry of a refused verified one.
 */
function unverifiedQuestion(
  people: readonly PickerOption[],
  unverified: ReadonlyMap<string, string>,
  groupName: string,
): { title: string; description: string | undefined } {
  const flagged = people.filter((person) => unverified.has(person.id));
  const title =
    people.length === 1
      ? `${people[0]!.title} ${groupName} grubuna eklensin mi?`
      : `${people.length} kişi ${groupName} grubuna eklensin mi?`;
  if (flagged.length === 0) return { title, description: undefined };
  if (people.length === 1)
    return { title, description: unverifiedAddText(unverified.get(people[0]!.id)!) };
  return {
    title,
    description: unverifiedBatchText(
      people.length,
      flagged.map((person) => ({ name: person.title, email: unverified.get(person.id)! })),
    ),
  };
}

/**
 * Üyeler: everyone in the Group and the Groups under it, with their role (Lider,
 * Koordinatör, Ekip üyesi), where they sit, their term's end and when they were added
 * when core knows it. Who has not paid this year carries a mark and has a view of their own, for
 * whom core tells it. Whoever may change the members adds (the candidate search)
 * and removes them, one by one or chosen together, and invites by e-mail (Davetler)
 * while core takes invitations.
 */
export function GroupMembers() {
  const {
    id,
    group,
    members,
    leaders,
    terms,
    canWrite,
    memberWrite,
    canReadUsers,
    canReadAudit,
    isTeam,
    reload,
  } = useGroupWorkspace();
  const { user } = useAuth();
  const fits = useListFitsScreen();
  const router = useRouter();
  const search = useSearchParams();
  const notify = useNotify();
  const { add: toast } = useToast();
  const [confirm, confirmDialog] = useConfirm();
  // The YTÜ question opens over the Üye ekle drawer, so it has its own dialog
  const [confirmMembers, membersDialog] = useConfirm();
  const [params, setParams] = useAddressFreeParams(useListParams({ view: 'all' }));
  const { invitations, reload: reloadInvitations } = useTeamInvitations(id, isTeam && memberWrite);
  const invites = invitations.status !== 'off';
  const yearKnown = members.some((m) => m.yearMember !== undefined);
  const offered: readonly MemberView[] = [
    'all',
    'leaders',
    'members',
    ...(yearKnown ? (['unpaid'] as const) : []),
    ...(invites ? (['invitations'] as const) : []),
  ];
  const view = offered.find((which) => which === params.view) ?? 'all';
  const columns = useColumnChoice('skylab.admin.columns.group-members', COLUMNS);

  const [memberOpen, setMemberOpen] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<PickerOption[]>([]);
  const [addingMembers, setAddingMembers] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const [inviting, setInviting] = useState({ open: false, address: '', back: false });
  const memberSubmit = useRef(false);
  const [addedMembers, setAddedMembers] = useState<{ groupId: string; ids: Set<string> }>({
    groupId: id,
    ids: new Set(),
  });
  const [added, setAdded] = useState<Map<string, string>>(new Map());
  // Why core kept the ones still chosen after a removal
  const [kept, setKept] = useState<ReadonlyMap<string, string>>(new Map());
  const [removing, setRemoving] = useState(false);
  const commands = useRef<HTMLDivElement>(null);

  // core's candidate search: names, or a whole address; masked addresses; YTÜ warnings
  const memberSearch = usePickerSearch(
    memberOpen,
    memberQuery,
    (query) => identityApi.memberCandidates(id, query),
    MEMBER_CANDIDATE_MIN,
  );

  // "Üye ekle" from the page's command bar opens the picker here
  const asked = search?.get('ekle') === '1';
  useEffect(() => {
    if (!asked || !memberWrite) return;
    setMemberQuery('');
    setSelectedMembers([]);
    setPickError(null);
    setMemberOpen(true);
    router.replace(window.location.pathname);
  }, [asked, memberWrite, router]);

  // When each one was added: the audit record's adds, for whoever reads it
  useEffect(() => {
    if (!canReadAudit) return;
    let live = true;
    identityApi
      .groupAudit(id, { actions: ['member.add', 'leader.add'], limit: 100 })
      .then((page) => live && setAdded(addedDates(page.items ?? [])))
      .catch(() => live && setAdded(new Map()));
    return () => {
      live = false;
    };
  }, [id, canReadAudit, members]);

  // Leaving halfway would drop the removals not sent yet: the browser asks first
  useEffect(() => {
    if (!removing) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers ask only when returnValue is set
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [removing]);

  const memberIds = useMemo(() => new Set(members.map((m) => m.id)), [members]);
  const roleOf = useMemo(() => {
    const roles = new Map(members.map((m) => [m.id, memberRole(m, leaders)]));
    return (m: Person): MemberRole => roles.get(m.id) ?? 'member';
  }, [members, leaders]);
  const termOf = useMemo(() => termsByPerson(terms, id, members), [terms, id, members]);
  const hasTerms = termOf.size > 0;
  const hasAdded = added.size > 0;
  const hasSources = members.some((m) => memberSourceLabel(group.path, m.sourceGroupPath));
  const sorted = useMemo(() => sortMembers(members, roleOf), [members, roleOf]);
  const inView = (which: MemberView) =>
    sorted.filter((m) =>
      which === 'all' || which === 'invitations'
        ? true
        : which === 'unpaid'
          ? m.yearMember === false
          : which === 'leaders'
            ? roleOf(m) !== 'member'
            : roleOf(m) === 'member',
    );
  const rows = inView(view).filter((m) => matchesQuery(params.q, m.firstName, m.lastName, m.email));
  const paged = paginateRows(rows, params.page, params.size);
  const selection = useRowSelection(`${params.q}|${view}|${paged.page}|${params.size}`);
  // A reason belongs to the choice it was given for: chosen again later, the row starts clean
  const { selected } = selection;
  useEffect(() => {
    setKept((current) =>
      [...current.keys()].every((who) => selected.has(who))
        ? current
        : new Map([...current].filter(([who]) => selected.has(who))),
    );
  }, [selected]);
  const leaderRows = sorted.filter((m) => roleOf(m) !== 'member').length;

  /** A Leader removes members, not someone from a Leader group (that is the Leaders page). */
  const removable = (m: Person) =>
    canWrite || (memberWrite && !isLeaderGroupPath(m.sourceGroupPath));

  const memberOptions: PickerOption[] = memberSearch.people
    .filter(
      (person) =>
        !person.alreadyMember &&
        !memberIds.has(person.id) &&
        !(addedMembers.groupId === id && addedMembers.ids.has(person.id)),
    )
    .map((person) => ({
      id: person.id,
      title: `${person.firstName} ${person.lastName}`.trim() || person.email,
      subtitle: person.email,
      // Only core's warning marks a person: a Privileged Group and an account not verified with YTÜ
      marker: person.warnings.includes('not_ytu_verified') ? UNVERIFIED_MARK : undefined,
    }));

  /** Holds the picker while `work` runs: one submission at a time, and the drawer stays open. */
  async function submitting<T>(work: () => Promise<T>): Promise<T> {
    memberSubmit.current = true;
    setAddingMembers(true);
    setPickError(null);
    try {
      return await work();
    } finally {
      memberSubmit.current = false;
      setAddingMembers(false);
    }
  }

  /**
   * Adds the people in order, sending unverifiedAck for the ones in `acked`.
   * The ones core refuses stay selected; returns them with why, for the
   * caller to say in one place.
   */
  async function addMembers(
    people: PickerOption[],
    acked: ReadonlySet<string>,
  ): Promise<{ person: PickerOption; text: string }[]> {
    const failures: { person: PickerOption; text: string }[] = [];
    let count = 0;
    for (const person of people) {
      try {
        if (acked.has(person.id)) {
          await identityApi.addMember(id, person.id, { unverifiedAck: true });
        } else {
          await identityApi.addMember(id, person.id);
        }
        count += 1;
        setAddedMembers((current) => ({
          groupId: id,
          ids: new Set([...(current.groupId === id ? current.ids : []), person.id]),
        }));
        setSelectedMembers((current) => current.filter((row) => row.id !== person.id));
      } catch (err) {
        failures.push({
          person,
          text: `${person.title}: ${coreProblemMessage(err, 'Üye eklenemedi')}`,
        });
      }
    }
    if (count > 0) notify.success(count === 1 ? 'Üye eklendi' : `${count} üye eklendi`);
    if (failures.length === 0) setMemberOpen(false);
    await reload();
    return failures;
  }

  /**
   * Adds the selected people. When core warns that some are not verified
   * with YTÜ (a Privileged target, grup-yonetimi 07), it asks first and sends
   * the reader's confirmation as unverifiedAck; otherwise it adds at once.
   * The Group's Privileged state comes only from core's answer, never its
   * name, and a check that cannot be read only means no warning. Turning the
   * question down adds nobody and keeps the selection.
   *
   * The question names the address to check. The candidate search masks it
   * unless the reader typed it whole, so the person's card gives it then;
   * when the card cannot be read, the masked address stands.
   */
  async function addSelectedMembers() {
    if (memberSubmit.current || selectedMembers.length === 0) return;
    const people = selectedMembers;
    const unverified = await submitting(async () => {
      const warns = await mapLimit(people, CHECKS_AT_ONCE, (person) =>
        warnsUnverified(id, person.id),
      );
      const flagged = people.filter((_, index) => warns[index]);
      if (flagged.length === 0) {
        const failures = await addMembers(people, new Set());
        if (failures.length > 0) setPickError(failures.map((failure) => failure.text).join(' '));
        return new Map<string, string>();
      }
      const emails = await mapLimit(flagged, CHECKS_AT_ONCE, async (person) => {
        const shown = person.subtitle ?? '';
        if (!masked(shown)) return shown;
        return identityApi
          .getUser(person.id)
          .then((card) => card.email || shown)
          .catch(() => shown);
      });
      return new Map(flagged.map((person, index) => [person.id, emails[index]!]));
    });
    if (unverified.size === 0) return;
    const acked = new Set(unverified.keys());
    // A retry from the question adds, and names, only the ones core refused the last time
    let left = people;
    confirmMembers({
      ...unverifiedQuestion(people, unverified, groupCalled(group)),
      actionLabel: UNVERIFIED_ADD_ACTION,
      destructive: false,
      onConfirm: async () => {
        const failures = await submitting(() => addMembers(left, acked));
        left = failures.map((failure) => failure.person);
        if (failures.length > 0) {
          throw new MembersRefused(failures.map((failure) => failure.text).join(' '));
        }
      },
      failure: (err) =>
        err instanceof MembersRefused ? err.message : coreProblemMessage(err, 'Üye eklenemedi'),
      afterFailure: () => unverifiedQuestion(left, unverified, groupCalled(group)),
      closesDrawer: true,
    });
  }

  function forget(userIds: readonly string[]) {
    setAddedMembers((current) => {
      if (current.groupId !== id) return current;
      const remaining = new Set(current.ids);
      for (const userId of userIds) remaining.delete(userId);
      return { groupId: id, ids: remaining };
    });
  }

  /**
   * Asks, then takes the people out, a few at once. The ones core refuses stay chosen, named in
   * the question and with the reason on their row, and the question goes on with them.
   */
  function askRemove(people: Person[]) {
    if (!people.length) return;
    if (removingIn.has(id)) {
      toast({ title: 'Önceki çıkarma sürüyor. Bitince tekrar dene.', type: 'info' });
      return;
    }
    let left = people;
    const question = () => removalQuestion(left, group, leaders, user?.id);
    confirm({
      ...question(),
      actionLabel: 'Gruptan çıkar',
      onConfirm: async (answered) => {
        removingIn.add(id);
        setRemoving(true);
        try {
          const { removed, refused } = await removeEach(
            left.map((m) => m.id),
            // core takes a Leader's changes one at a time (429 for a second one)
            canWrite ? REMOVALS_AT_ONCE : 1,
            (userId) => identityApi.removeMember(id, userId),
            answered,
          );
          if (refused.size) {
            // An answer that got lost may hide a removal: the list says who is out
            const now = await identityApi.members(id).catch(() => null);
            answered();
            for (const m of now ? left : []) {
              if (!refused.has(m.id) || !isOut(m, now!)) continue;
              refused.delete(m.id);
              removed.push(m.id);
            }
          }
          left = left.filter((m) => refused.has(m.id));
          const reasons = new Map([...refused].map(([who, err]) => [who, removalProblem(err)]));
          setKept(reasons);
          forget(removed);
          selection.drop(removed);
          if (removed.length) {
            notify.success(
              removed.length === 1 ? 'Üye çıkarıldı' : `${removed.length} üye çıkarıldı`,
            );
            await reload();
          }
          if (left.length) throw new MembersRefused(refusalSummary(left, reasons));
        } finally {
          removingIn.delete(id);
          setRemoving(false);
        }
      },
      failure: (err) => (err instanceof MembersRefused ? err.message : removalProblem(err)),
      afterFailure: question,
      // The row or the bulk bar that asked is gone
      focusAfter: () => commands.current?.querySelector('button'),
    });
  }

  function openPicker() {
    setMemberQuery('');
    setSelectedMembers([]);
    setPickError(null);
    setMemberOpen(true);
  }

  /**
   * The invitation takes the place of the picker, with the address typed there; the picker comes
   * back after it when people were already chosen in it.
   */
  function openInvite(address = '') {
    setInviting({ open: true, address, back: memberOpen && selectedMembers.length > 0 });
    setMemberOpen(false);
  }

  function closeInvite() {
    setInviting((current) => ({ ...current, open: false }));
    if (!inviting.back) return;
    setMemberQuery('');
    setMemberOpen(true);
  }

  // The first read did not tell whether core takes invitations: once more as the picker opens
  const askAgain = memberOpen && invitations.status === 'off' && invitations.unknown === true;
  useEffect(() => {
    if (askAgain) void reloadInvitations();
  }, [askAgain, reloadInvitations]);

  const typedAddress = looksLikeAddress(memberQuery);
  const nobodyMatched =
    memberSearch.ready &&
    !memberSearch.loading &&
    !memberSearch.failed &&
    memberOptions.length === 0;

  const personHref = (m: Person) =>
    canReadUsers ? `/users/${encodeURIComponent(m.id)}` : undefined;
  const chooses = memberWrite && paged.slice.some(removable);

  const listColumns: DataListColumn<Person>[] = [
    ...(chooses
      ? [
          selectionColumn<Person>({
            selection,
            pageIds: paged.slice.filter(removable).map((m) => m.id),
            idOf: (m) => m.id,
            nameOf: personName,
          }),
        ]
      : []),
    {
      id: 'name',
      width: 'minmax(0,1fr)',
      header: 'Ad',
      cell: (m) => (
        <span className="flex min-w-0 items-center gap-3">
          <Avatar name={personName(m)} email={m.email} src={profilePictureSrc(m)} size="sm" />
          <DataListTitle
            title={personName(m)}
            subtitle={
              <span className="min-w-0">
                <span className={`${TEXT_SECONDARY} block truncate`}>
                  {/* A phone has no room for the role column */}
                  {columns.isShown('role') && roleOf(m) !== 'member' ? (
                    <span className="sm:hidden">{`${memberRoleLabel(roleOf(m), isTeam)} · `}</span>
                  ) : null}
                  {m.email}
                </span>
                {selection.selected.has(m.id) && kept.has(m.id) ? (
                  <span className="text-destructive block text-[13px] break-words">
                    {kept.get(m.id)}
                  </span>
                ) : null}
              </span>
            }
          />
          {m.yearMember === false ? (
            <StatusChip kind="pending" label="Üye değil" className="shrink-0" />
          ) : null}
        </span>
      ),
    },
    ...(columns.isShown('role')
      ? [
          {
            id: 'role',
            width: '7.5rem',
            from: 'sm' as const,
            header: 'Rol',
            cell: (m: Person) => {
              const role = roleOf(m);
              return (
                <StatusChip
                  kind={role === 'member' ? 'neutral' : 'member'}
                  label={memberRoleLabel(role, isTeam)}
                />
              );
            },
          },
        ]
      : []),
    ...(hasSources && columns.isShown('from')
      ? [
          {
            id: 'from',
            width: '11rem',
            from: 'lg' as const,
            header: 'Nereden',
            cell: (m: Person) => (
              <span className={`text-secondary-foreground ${TEXT_SECONDARY} block truncate`}>
                {memberSourceLabel(group.path, m.sourceGroupPath) ?? 'Doğrudan'}
              </span>
            ),
          },
        ]
      : []),
    ...(hasTerms && columns.isShown('term')
      ? [
          {
            id: 'term',
            width: '9rem',
            from: 'md' as const,
            header: 'Görev sonu',
            cell: (m: Person) => {
              const term = termOf.get(m.id);
              if (!term) return <span className="text-subtle-foreground">—</span>;
              return term.status === 'active' ? (
                <span className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
                  {endLabel(term.endsAt)}
                </span>
              ) : (
                <StatusChip kind={statusKind(term.status)} label={statusLabel(term.status)} />
              );
            },
          },
        ]
      : []),
    ...(hasAdded && columns.isShown('added')
      ? [
          {
            id: 'added',
            width: '7.5rem',
            from: 'md' as const,
            header: 'Eklendi',
            cell: (m: Person) => {
              const at = added.get(m.id);
              return at ? (
                <span className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
                  {shortDay(at)}
                </span>
              ) : (
                <span className="text-subtle-foreground">—</span>
              );
            },
          },
        ]
      : []),
    {
      id: 'actions',
      width: '2.5rem',
      label: 'Eylemler',
      interactive: true,
      align: 'end',
      cell: (m: Person) =>
        personHref(m) || removable(m) ? (
          <RowMenu rowName={personName(m)}>
            {personHref(m) ? (
              <MenuLinkItem icon={UserRound} render={<Link href={personHref(m)!} />}>
                Kişi kartı
              </MenuLinkItem>
            ) : null}
            {removable(m) ? (
              <MenuItem icon={UserMinus} onClick={() => askRemove([m])}>
                Gruptan çıkar
              </MenuItem>
            ) : null}
          </RowMenu>
        ) : null,
    },
  ];

  const views: ListView<MemberView>[] = [{ value: 'all', label: 'Tümü', count: sorted.length }];
  if (leaderRows > 0) {
    views.push(
      { value: 'leaders', label: 'Liderler', count: leaderRows },
      {
        value: 'members',
        label: isTeam ? 'Ekip üyeleri' : 'Grup üyeleri',
        count: sorted.length - leaderRows,
      },
    );
  }
  if (yearKnown) {
    views.push({ value: 'unpaid', label: 'Üye olmayanlar', count: inView('unpaid').length });
  }
  if (invites) {
    views.push({
      value: 'invitations',
      label: 'Davetler',
      count:
        invitations.status === 'ready'
          ? invitations.rows.filter((row) => row.status === 'pending').length
          : undefined,
    });
  }
  const filtered = Boolean(params.q.trim()) || view !== 'all';
  const paging = {
    total: rows.length,
    page: paged.page,
    pageSize: params.size,
    onPage: (page: number) => setParams({ page }),
    onPageSize: (size: number) => setParams({ size }),
  };

  return (
    <div className={cn('flex flex-col gap-3', fits && 'md:min-h-0 md:flex-1')}>
      <div ref={commands} className="contents">
        {selection.count ? (
          <SelectionBar count={selection.count} onClear={selection.clear}>
            <Command
              icon={UserMinus}
              label="Gruptan çıkar"
              onClick={() =>
                askRemove(paged.slice.filter((m) => selection.selected.has(m.id) && removable(m)))
              }
            />
          </SelectionBar>
        ) : view === 'invitations' ? (
          <CommandBar label="Davet komutları">
            <Command primary icon={Mail} label="E-postayla davet et" onClick={() => openInvite()} />
          </CommandBar>
        ) : memberWrite ? (
          <CommandBar label="Üye komutları">
            <Command primary icon={UserPlus} label="Üye ekle" onClick={openPicker} />
          </CommandBar>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <ListToolbar
            query={params.q}
            onQuery={(q) => setParams({ q })}
            commitDelay={250}
            placeholder={view === 'invitations' ? 'Adres veya davet eden' : 'Ad veya e-posta'}
            searchLabel={view === 'invitations' ? 'Davet ara' : 'Üye ara'}
            views={views.length > 1 ? views : undefined}
            view={view}
            onView={(next) => setParams({ view: next })}
            columns={
              view === 'invitations' ? undefined : (
                <ColumnPicker
                  columns={COLUMNS.filter(
                    (column) =>
                      (column.id !== 'term' || hasTerms) &&
                      (column.id !== 'added' || hasAdded) &&
                      (column.id !== 'from' || hasSources),
                  )}
                  isShown={columns.isShown}
                  onToggle={columns.toggle}
                />
              )
            }
          />
        </div>
        {/* The pages stay in sight at the foot of a list that fits the screen; the top ones are for phones */}
        {view === 'invitations' ? null : (
          <ListPager {...paging} placement="top" className={fits ? 'md:hidden' : undefined} />
        )}
      </div>
      {view === 'invitations' ? (
        <GroupInvitations
          invitations={invitations}
          reload={reloadInvitations}
          params={params}
          setParams={setParams}
          focusAfter={() => commands.current?.querySelector('button')}
        />
      ) : (
        <>
          <ListBody label="Üyeler">
            {rows.length === 0 ? (
              view === 'unpaid' && !params.q.trim() ? (
                <EmptyState kind="first-use" title="Üye olmayan yok" />
              ) : filtered ? (
                <EmptyState kind="no-results" onClear={() => setParams({ q: '', view: 'all' })} />
              ) : (
                <EmptyState kind="first-use" title="Henüz üye yok" />
              )
            ) : (
              <DataList
                columns={listColumns}
                rows={paged.slice}
                getRowId={(m) => m.id}
                rowHref={personHref}
                rowLabel={personName}
              />
            )}
          </ListBody>
          <ListPager {...paging} />
        </>
      )}
      {confirmDialog}
      <PickerDrawer
        open={memberOpen}
        onClose={() => {
          if (!memberSubmit.current) setMemberOpen(false);
        }}
        title="Üye ekle"
        query={memberQuery}
        onQuery={setMemberQuery}
        placeholder="Ad veya tam e-posta"
        loading={memberSearch.loading}
        failed={memberSearch.failed}
        options={memberOptions}
        emptyMessage={
          !memberSearch.ready ? MEMBER_CANDIDATE_HINT : invites ? 'Kullanıcı yok.' : NO_CANDIDATE
        }
        error={pickError}
        selection={{
          items: selectedMembers,
          onChange: setSelectedMembers,
          onSubmit: addSelectedMembers,
          busy: addingMembers,
          submitLabel: 'Seçilenleri ekle',
        }}
      >
        {invites && !addingMembers && (typedAddress || nobodyMatched) ? (
          <Button
            variant="outline"
            className={BUTTON_TEXT}
            onClick={() => openInvite(typedAddress ? memberQuery.trim() : '')}
          >
            <Mail aria-hidden />
            E-postayla davet et
          </Button>
        ) : null}
        {membersDialog}
      </PickerDrawer>
      <InviteDrawer
        groupId={id}
        open={inviting.open}
        address={inviting.address}
        isWaiting={(sent) =>
          invitations.status === 'ready' &&
          invitations.rows.some((row) => row.id === sent && row.status === 'pending')
        }
        onClose={closeInvite}
        onSent={() => void reloadInvitations()}
        // Back in the picker, focus goes to its search
        finalFocus={() =>
          inviting.back ? null : (commands.current?.querySelector('button') ?? null)
        }
      />
    </div>
  );
}
