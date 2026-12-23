'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { Pencil, RefreshCw } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import { ResourceDrawer } from '@/components/workspace/ResourceForms';
import { ResourceTitle } from '@/components/workspace/ResourceTitle';
import { TaskText } from '@/components/workspace/TaskText';
import { LeaveForTeamPage, useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { useCourseChoices } from '@/components/workspace/use-learning';
import { useScanPoll } from '@/components/workspace/use-resources';
import { useAuth } from '@/context/AuthContext';
import { learningApi, type Resource } from '@/lib/api/workspace-learning';
import {
  resourceHref,
  resourceLine,
  resourceProblemMessage,
  resourceScopes,
} from '@/lib/team-resources';
import { dateLabel, lineName, scopeLabel } from '@/lib/team-workspace';
import { useRefreshOnReturn } from '@/lib/use-refresh-on-return';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** One resource: a note's whole text; a link or a file opened by its address too. */
export default function ResourcePage() {
  const params = useParams<{ resourceId: string }>();
  const resourceId = decodeURIComponent(params.resourceId);
  const workspace = useTeamWorkspace();
  const teamId = workspace?.teamId ?? '';
  const [resource, setResource] = useState<Resource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const { user } = useAuth();
  const courses = useCourseChoices(teamId, editing);

  const load = useCallback(async () => {
    if (!teamId) return;
    try {
      setResource(await learningApi.resource(teamId, resourceId));
      setError(null);
    } catch (cause) {
      setError(resourceProblemMessage(cause, 'Kaynak yüklenemedi'));
    }
  }, [teamId, resourceId]);

  useEffect(() => {
    void load();
  }, [load]);
  useRefreshOnReturn(() => void load());
  useScanPoll(resource && [resource], load);
  useChromeCrumbName(resourceHref(teamId, resourceId), resource?.title);

  if (!workspace) return <LeaveForTeamPage />;
  if (!resource) {
    return error ? (
      <EmptyState kind="failed" title={error} onRetry={() => void load()} />
    ) : (
      <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>
    );
  }

  const summary = workspace.summary;
  const writes = Boolean(resource.can.edit) && !resource.archivedAt && summary !== null;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <CommandBar label="Kaynak komutları">
        {writes ? <Command icon={Pencil} label="Düzenle" onClick={() => setEditing(true)} /> : null}
        <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
      </CommandBar>
      {error ? <EmptyState kind="failed" title={error} onRetry={() => void load()} /> : null}
      <ObjectCard
        title={resource.title}
        action={resource.archivedAt ? <StatusChip kind="neutral" label="Arşivde" /> : null}
      >
        <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
          {[
            lineName(resource.addedBy),
            dateLabel(resource.createdAt),
            scopeLabel(resource.scope, summary),
            ...resource.tags.map((tag) => `#${tag}`),
          ].join(' · ')}
        </p>
        {resource.kind === 'note' ? (
          <TaskText text={resource.note ?? ''} />
        ) : (
          <div className="min-w-0">
            <ResourceTitle teamId={teamId} resource={resource} onError={setOpenError} />
            <p className={cn('text-muted-foreground break-all', TEXT_SECONDARY)}>
              {resourceLine(resource)}
            </p>
          </div>
        )}
        {openError ? (
          <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
            {openError}
          </p>
        ) : null}
      </ObjectCard>
      {writes ? (
        <ResourceDrawer
          open={editing}
          onClose={() => setEditing(false)}
          summary={resourceScopes(summary, user?.groups ?? []) ?? summary}
          courses={courses}
          resource={resource}
          onSaved={() => {
            setEditing(false);
            void load();
          }}
          onFailed={() => void load()}
        />
      ) : null}
    </div>
  );
}
