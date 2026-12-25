'use client';

import { CopyButton } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useState } from 'react';
import { SummaryStrip } from '@/components/chrome/ListPage';
import { ObjectCard, ObjectEssentials } from '@/components/chrome/object-page/ObjectPage';
import { useGroupWorkspace } from '@/components/identity/group/GroupWorkspace';
import { ACCESS_REQUESTS_HREF, showsAccessRequests } from '@/lib/access-requests';
import { accessRequestsApi, type AccessRequest } from '@/lib/api/access-requests';
import { identityApi, type TeamAuditRecord } from '@/lib/api/identity';
import { useCapabilities } from '@/lib/capabilities-context';
import {
  GROUP_KIND_LABELS,
  auditActionLabel,
  auditByline,
  groupKind,
  groupSectionHref,
  isEveryone,
  memberRole,
  type GroupSection,
} from '@/lib/group-page';
import { formatApplicantWhen } from '@/lib/tickets-ui';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * Genel bakış: the Group's figures on one line (each opening its page), its key facts and,
 * for whoever reads the audit record, the latest changes. `figures={false}` leaves the
 * figures' line out, under a page that has its own.
 */
export function GroupOverview({ figures = true }: { figures?: boolean }) {
  const { id, base, group, members, leaders, roles, rolesReadable, managed, isTeam, canReadAudit } =
    useGroupWorkspace();
  const [recent, setRecent] = useState<TeamAuditRecord[] | null>(null);

  useEffect(() => {
    if (!canReadAudit) return;
    let live = true;
    identityApi
      .groupAudit(id, { limit: 5 })
      .then((page) => live && setRecent(page.items ?? []))
      .catch(() => live && setRecent(null));
    return () => {
      live = false;
    };
  }, [id, canReadAudit]);

  // Only a Team is asked for, while core's access requests are on
  const readsRequests = showsAccessRequests(useCapabilities()) && isTeam;
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  useEffect(() => {
    if (!readsRequests) return;
    let live = true;
    accessRequestsApi
      .pending()
      .then((rows) => live && setRequests((rows ?? []).filter((row) => row.groupId === id)))
      .catch(() => live && setRequests([]));
    return () => {
      live = false;
    };
  }, [id, readsRequests]);

  const href = (section: GroupSection) => groupSectionHref(base, id, section);
  const leaderRows = members.filter((m) => memberRole(m, leaders) !== 'member').length;
  const leaderCount = managed?.leaderCount ?? leaderRows;
  const subTeams = managed?.children?.length ?? 0;
  const attrs = group.attributes ?? {};

  return (
    <div className="flex flex-col gap-4">
      {figures ? (
        <SummaryStrip
          label="Grup sayıları"
          items={[
            {
              key: 'members',
              label: isEveryone(group.path) ? 'Kişi' : 'Üye',
              value: members.length,
              href: href('members'),
            },
            ...(isTeam && managed
              ? [
                  { key: 'leaders', label: 'Lider', value: leaderCount, href: href('leaders') },
                  { key: 'subTeams', label: 'Alt ekip', value: subTeams, href: href('leaders') },
                ]
              : leaderRows > 0
                ? [
                    {
                      key: 'leaders',
                      label: 'Lider',
                      value: leaderRows,
                      href: `${href('members')}?view=leaders`,
                    },
                  ]
                : []),
            ...(rolesReadable
              ? [{ key: 'roles', label: 'Uygulama rolü', value: roles.length, href: href('roles') }]
              : []),
          ]}
        />
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <ObjectEssentials
          editHref={href('settings')}
          editName="Grup ayarlarını aç"
          items={[
            { label: 'Kod', value: group.name },
            { label: 'Tür', value: GROUP_KIND_LABELS[groupKind(group.path)] },
            ...(attrs.display_name_tr
              ? [{ label: 'Görünen ad', value: attrs.display_name_tr }]
              : []),
            ...(attrs.display_name_en
              ? [{ label: 'İngilizce ad', value: attrs.display_name_en }]
              : []),
            {
              label: 'Yol',
              value: (
                <span className="flex min-w-0 items-center gap-1">
                  <span className="min-w-0 break-all">{group.path}</span>
                  <CopyButton
                    value={group.path}
                    label="Yolu kopyala"
                    variant="ghost"
                    size="icon-sm"
                  />
                </span>
              ),
            },
            ...(attrs.description_tr ? [{ label: 'Açıklama', value: attrs.description_tr }] : []),
          ]}
        />
        {requests.length ? (
          <ObjectCard
            title="Katılma talepleri"
            href={`${ACCESS_REQUESTS_HREF}?q=${encodeURIComponent(requests[0]!.teamName)}`}
            linkName="Katılma taleplerini aç"
          >
            <p className="text-foreground text-sm">{requests.length} talep bekliyor</p>
          </ObjectCard>
        ) : null}
        {recent ? (
          <ObjectCard title="Son değişiklikler" href={href('audit')} linkName="Denetim kaydını aç">
            {recent.length ? (
              <ul className="divide-border-subtle flex flex-col divide-y">
                {recent.map((row) => (
                  <li key={row.id} className="flex items-baseline justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="text-foreground block text-sm">
                        {auditActionLabel(row.action)}
                        {row.target?.displayName ? `: ${row.target.displayName}` : ''}
                      </span>
                      <span className={`text-subtle-foreground block ${TEXT_SECONDARY}`}>
                        {auditByline(row)}
                      </span>
                    </span>
                    <span className={`text-subtle-foreground shrink-0 ${TEXT_SECONDARY}`}>
                      {formatApplicantWhen(row.occurredAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Kayıt yok</p>
            )}
          </ObjectCard>
        ) : null}
      </div>
    </div>
  );
}
