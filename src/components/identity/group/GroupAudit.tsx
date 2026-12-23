'use client';

import { useCallback } from 'react';
import { Forbidden } from '@/components/chrome/PageState';
import { AuditRecords } from '@/components/identity/AuditRecords';
import { useGroupWorkspace } from '@/components/identity/group/GroupWorkspace';
import { identityApi, type TeamAuditRecord } from '@/lib/api/identity';
import { auditActionLabel, auditByline, auditSuccessor } from '@/lib/group-page';

const PAGE = 50;

function groupLabel(row: TeamAuditRecord, root: string): string | null {
  const path = row.group?.currentPath ?? row.group?.path;
  if (!path || path === root) return null;
  return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
}

/**
 * Denetim kaydı (Entra's audit logs, for one Group): who changed what in the
 * Group and the Groups under it, newest first, fifty at a time. core's
 * `audit.read` (ADMIN, YK, DK) reads it.
 */
export function GroupAudit() {
  const { id, group, canReadAudit } = useGroupWorkspace();
  const read = useCallback(
    (cursor?: string) => identityApi.groupAudit(id, { limit: PAGE, ...(cursor ? { cursor } : {}) }),
    [id],
  );
  if (!canReadAudit) return <Forbidden />;
  return (
    <AuditRecords
      read={read}
      title={(row) => auditActionLabel(row.action)}
      subject={(row) =>
        [row.target?.displayName, auditSuccessor(row)].filter(Boolean).join(' · ') || null
      }
      detail={(row) => [auditByline(row), groupLabel(row, group.path)].filter(Boolean).join(' · ')}
    />
  );
}
