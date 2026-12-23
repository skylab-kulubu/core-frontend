'use client';

import { MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import { Library, Plus, RefreshCw, Settings } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { ListBody, RowMenu, useListFitsScreen } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState } from '@/components/chrome/PageState';
import { Select } from '@/components/chrome/Select';
import { ModuleOptions } from '@/components/workspace/ModuleSelect';
import { LibrarySettingsDrawer, ResourceDrawer } from '@/components/workspace/ResourceForms';
import { ResourceTitle } from '@/components/workspace/ResourceTitle';
import {
  LeaveForTeamPage,
  WorkspaceSummaryNotice,
  useTeamWorkspace,
} from '@/components/workspace/TeamWorkspace';
import { useCourseChoices } from '@/components/workspace/use-learning';
import { useResources } from '@/components/workspace/use-resources';
import { useAuth } from '@/context/AuthContext';
import { learningApi, type Resource } from '@/lib/api/workspace-learning';
import { activeModules } from '@/lib/team-learning';
import {
  RESOURCE_QUERY_MAX,
  resourceLine,
  resourceProblemMessage,
  resourceScopes,
  resourcesAreClosed,
  sameTag,
  tagsOf,
} from '@/lib/team-resources';
import { lineName, scopeLabel, shortWhen } from '@/lib/team-workspace';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

type View = 'all' | 'link' | 'file' | 'note' | 'archived';

/** Kaynaklar: the Team's links, files and notes, found by text, tag and module. */
export default function ResourcesPage() {
  const workspace = useTeamWorkspace();
  const fits = useListFitsScreen();
  const { user } = useAuth();
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const teamId = workspace?.teamId ?? '';
  const summary = workspace?.summary ?? null;

  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>('all');
  const [tag, setTag] = useState('');
  const [moduleId, setModuleId] = useState('');
  const { rows, off, error, load } = useResources(teamId, query.trim());
  const courses = useCourseChoices(teamId, Boolean(teamId) && !off);
  // A search narrows the rows; the tags and the known ones stay those of the whole library
  const [whole, setWhole] = useState<Resource[]>([]);
  useEffect(() => {
    if (rows && !query.trim()) setWhole(rows);
  }, [rows, query]);

  const [form, setForm] = useState<{ open: boolean; resource: Resource | null }>({
    open: false,
    resource: null,
  });
  const [settings, setSettings] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (!workspace) return <LeaveForTeamPage />;
  if (off) return <EmptyState kind="first-use" title="Kaynaklar henüz açık değil" />;

  const scopes = resourceScopes(summary, user?.groups ?? []);
  const live = (rows ?? []).filter((row) => !row.archivedAt);
  const archived = (rows ?? []).filter((row) => row.archivedAt);
  const matches = (row: Resource) =>
    (!tag || row.tags.some((other) => sameTag(other, tag))) &&
    (!moduleId || row.moduleId === moduleId);
  const inView: Record<View, Resource[]> = {
    all: live.filter(matches),
    link: live.filter((row) => row.kind === 'link' && matches(row)),
    file: live.filter((row) => row.kind === 'file' && matches(row)),
    note: live.filter((row) => row.kind === 'note' && matches(row)),
    archived: archived.filter(matches),
  };
  const views: Array<{ value: View; label: string; count: number }> = [
    { value: 'all', label: 'Hepsi', count: inView.all.length },
    { value: 'link', label: 'Bağlantı', count: inView.link.length },
    { value: 'file', label: 'Dosya', count: inView.file.length },
    { value: 'note', label: 'Not', count: inView.note.length },
  ];
  if (archived.length || view === 'archived') {
    views.push({ value: 'archived', label: 'Arşiv', count: inView.archived.length });
  }
  const shown = inView[view];
  const filtered = Boolean(query.trim() || tag || moduleId);
  const tags = tagsOf(whole);
  const modules = new Map(
    courses.flatMap((course) => activeModules(course).map((row) => [row.id, row.title] as const)),
  );
  const now = new Date();

  async function edit(row: Resource) {
    setActionError(null);
    try {
      // The list has a note's beginning only
      setForm({ open: true, resource: await learningApi.resource(teamId, row.id) });
    } catch (cause) {
      setActionError(resourceProblemMessage(cause, 'Kaynak açılamadı'));
      void load();
    }
  }

  async function setArchived(row: Resource, value: boolean) {
    try {
      await learningApi.updateResource(teamId, row.id, { archived: value });
    } finally {
      await load();
    }
  }

  function archive(row: Resource) {
    confirm({
      title: `"${row.title}" arşivlensin mi?`,
      description: 'Listeden kalkar. Arşivden çıkarabilirsin.',
      actionLabel: 'Arşivle',
      failure: (cause) => resourceProblemMessage(cause, 'Arşivlenemedi'),
      onConfirm: async () => {
        await setArchived(row, true);
        notify.undoable(
          'Kaynak arşivlendi',
          () => setArchived(row, false),
          'Kaynak arşivden çıktı',
        );
      },
    });
  }

  async function restore(row: Resource) {
    setActionError(null);
    try {
      await setArchived(row, false);
      notify.success('Kaynak arşivden çıktı');
    } catch (cause) {
      setActionError(resourceProblemMessage(cause, 'Arşivden çıkarılamadı'));
    }
  }

  const columns = [
    {
      id: 'title',
      width: 'minmax(0,1fr)',
      header: 'Kaynak',
      cell: (row: Resource) => (
        <div className="min-w-0">
          <ResourceTitle
            teamId={teamId}
            resource={row}
            onError={setActionError}
            className="text-foreground font-medium"
          />
          <p className={cn('text-muted-foreground truncate', TEXT_SECONDARY)}>
            {resourceLine(row)}
          </p>
          <p className={cn('text-subtle-foreground truncate', TEXT_SECONDARY)}>
            {[
              row.moduleId ? modules.get(row.moduleId) : null,
              row.scope.length ? scopeLabel(row.scope, summary) : null,
              ...row.tags.map((text) => `#${text}`),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      ),
    },
    {
      id: 'added',
      width: '12rem',
      from: 'md' as const,
      header: 'Ekleyen',
      cell: (row: Resource) => (
        <div className={cn('min-w-0', TEXT_SECONDARY)}>
          <p className="text-secondary-foreground truncate">{lineName(row.addedBy)}</p>
          <p className="text-muted-foreground">{shortWhen(row.createdAt, now)}</p>
        </div>
      ),
    },
    {
      id: 'actions',
      width: '2.5rem',
      header: <span className="sr-only">Eylemler</span>,
      cell: (row: Resource) =>
        row.can.edit ? (
          <RowMenu rowName={row.title}>
            {row.archivedAt ? (
              <MenuItem onClick={() => void restore(row)}>Arşivden çıkar</MenuItem>
            ) : (
              <>
                <MenuItem onClick={() => void edit(row)}>Düzenle</MenuItem>
                <MenuItem onClick={() => archive(row)}>Arşivle</MenuItem>
              </>
            )}
          </RowMenu>
        ) : null,
    },
  ];

  return (
    <div className={cn('flex min-w-0 flex-col gap-4', fits && 'md:min-h-0 md:flex-1')}>
      <WorkspaceSummaryNotice workspace={workspace} />
      <CommandBar label="Kaynak komutları">
        {scopes ? (
          <Command
            primary
            icon={Plus}
            label="Kaynak ekle"
            onClick={() => setForm({ open: true, resource: null })}
          />
        ) : null}
        {summary?.can.manage ? (
          <Command icon={Settings} label="Ayarlar" onClick={() => setSettings(true)} />
        ) : null}
        <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
      </CommandBar>
      {actionError ? (
        <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
          {actionError}
        </p>
      ) : null}

      <ListToolbar<View>
        query={query}
        onQuery={(text) => setQuery(text.slice(0, RESOURCE_QUERY_MAX))}
        commitDelay={250}
        placeholder="Kaynak ara"
        searchLabel="Kaynak ara"
        views={views}
        view={view}
        onView={setView}
        viewsLabel="Kaynaklar"
      >
        {tags.length || tag ? (
          <Select
            aria-label="Etiket"
            className="w-40"
            value={tag}
            onChange={(event) => setTag(event.target.value)}
          >
            <option value="">Bütün etiketler</option>
            {tag && !tags.includes(tag) ? <option value={tag}>{tag}</option> : null}
            {tags.map((text) => (
              <option key={text} value={text}>
                {text}
              </option>
            ))}
          </Select>
        ) : null}
        {modules.size ? (
          <Select
            aria-label="Modül"
            className="w-40"
            value={moduleId}
            onChange={(event) => setModuleId(event.target.value)}
          >
            <option value="">Bütün modüller</option>
            <ModuleOptions courses={courses} />
          </Select>
        ) : null}
      </ListToolbar>

      <ListBody label="Kaynaklar">
        {error ? (
          <EmptyState kind="failed" title={error} onRetry={() => void load()} />
        ) : !rows ? (
          <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>
        ) : shown.length ? (
          <DataList
            columns={columns}
            rows={shown}
            getRowId={(row) => row.id}
            rowLabel={(row) => row.title}
          />
        ) : (
          <EmptyState
            kind={filtered ? 'no-results' : 'first-use'}
            title={filtered ? undefined : view === 'archived' ? 'Arşiv boş' : 'Kaynak yok'}
            action={
              scopes && !filtered && view !== 'archived' ? (
                <Command
                  icon={Library}
                  label="Kaynak ekle"
                  onClick={() => setForm({ open: true, resource: null })}
                />
              ) : undefined
            }
            onClear={() => {
              setQuery('');
              setTag('');
              setModuleId('');
            }}
          />
        )}
      </ListBody>

      {summary ? (
        <ResourceDrawer
          open={form.open}
          onClose={() => setForm((last) => ({ ...last, open: false }))}
          summary={scopes ?? summary}
          courses={courses}
          resource={form.resource}
          known={whole.map((row) => row.id)}
          onSaved={() => {
            setForm((last) => ({ ...last, open: false }));
            void load();
          }}
          onFailed={(cause) => {
            void load();
            // The button to add goes with it
            if (resourcesAreClosed(cause)) workspace.reload();
          }}
        />
      ) : null}
      {summary?.can.manage ? (
        <LibrarySettingsDrawer
          open={settings}
          onClose={() => setSettings(false)}
          summary={summary}
          onSaved={() => {
            setSettings(false);
            workspace.reload();
          }}
        />
      ) : null}
      {confirmDialog}
    </div>
  );
}
