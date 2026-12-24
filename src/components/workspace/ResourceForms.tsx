'use client';

import { FileUpload, type FileUploadItem } from '@skylab-kulubu/skylcn-ui';
import { useRef, useState } from 'react';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { Select } from '@/components/chrome/Select';
import { Switch } from '@/components/chrome/Switch';
import { FormDrawer, LongField, TextField, useSendOnce } from '@/components/workspace/FormDrawer';
import { ScopePicker, initialScope } from '@/components/workspace/MeetingForms';
import { ModuleSelect } from '@/components/workspace/ModuleSelect';
import { identityApi } from '@/lib/api/identity';
import { ProblemError } from '@/lib/api/core';
import { mediaApi } from '@/lib/api/media';
import {
  learningApi,
  type Course,
  type Resource,
  type ResourceInput,
  type ResourceKind,
} from '@/lib/api/workspace-learning';
import { WORKSPACE_PROBLEMS, workspacesApi, type WorkspaceSummary } from '@/lib/api/workspaces';
import {
  RESOURCE_ACCEPT,
  RESOURCE_FILE_RULES,
  RESOURCE_KIND_LABELS,
  RESOURCE_NOTE_MAX,
  RESOURCE_TITLE_MAX,
  RESOURCES_CLOSED,
  newResourceBody,
  resourceChanges,
  resourceFileRefusal,
  resourceForm,
  resourceProblemMessage,
  resourceUploadFailure,
  sameResource,
} from '@/lib/team-resources';
import { LINK_MAX } from '@/lib/team-tasks';
import { useNotify } from '@/lib/ui/use-notify';

type Upload = FileUploadItem & { mediaId?: string; file?: File };

/** One file sent to core as soon as it is picked; the resource takes it once it is up. */
function useUpload(teamId: string, onFailed: (cause: unknown) => void) {
  const [item, setItem] = useState<Upload | null>(null);
  const last = useRef(0);

  async function pick(file: File) {
    // An answer for a file replaced or taken out meanwhile is left alone
    const id = `kaynak-${++last.current}`;
    const base = { id, name: file.name, size: file.size };
    const refusal = resourceFileRefusal(file);
    if (refusal) {
      setItem({ ...base, status: 'error', error: refusal });
      return;
    }
    setItem({ ...base, file, status: 'uploading' });
    const change = (next: Partial<Upload>) =>
      setItem((shown) => (shown?.id === id ? { ...shown, ...next } : shown));
    try {
      // Asked again first: a large file is not sent where members no longer add
      const { can, settings } = await workspacesApi.summary(teamId, true);
      if (settings.memberResources === false && !can.manageSome) {
        throw new ProblemError(403, 'Forbidden', { code: WORKSPACE_PROBLEMS.resourcesClosed });
      }
      const media = await mediaApi.upload(file, 'team_resource');
      change({ status: 'ready', mediaId: media.id });
    } catch (cause) {
      change({ status: 'error', error: resourceUploadFailure(cause) });
      onFailed(cause);
    }
  }

  return { item, pick, clear: () => setItem(null) };
}

/**
 * A resource, new or changed (core POST …/resources, PATCH …/resources/{id}). Its kind and its
 * file are the new one's only. `summary` names the scopes the reader may add to
 * (`resourceScopes`).
 */
export function ResourceDrawer({
  open,
  onClose,
  summary,
  courses,
  resource = null,
  known = [],
  onSaved,
  onFailed,
}: {
  open: boolean;
  onClose: () => void;
  summary: WorkspaceSummary;
  courses: readonly Course[];
  /** Read on its own, with its whole note. */
  resource?: Resource | null;
  /** The resources already there, for a new one. */
  known?: readonly string[];
  onSaved: () => void;
  onFailed: (cause: unknown) => void;
}) {
  const notify = useNotify();
  const teamId = summary.team.id;
  const sendOnce = useSendOnce<ResourceInput, Resource>();
  const { item, pick, clear } = useUpload(teamId, onFailed);

  const [shownOpen, setShownOpen] = useState(open);
  if (open !== shownOpen) {
    setShownOpen(open);
    if (open) clear();
  }

  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={resource ? 'Kaynağı düzenle' : 'Kaynak ekle'}
      action={resource ? 'Kaydet' : 'Ekle'}
      failure={resource ? 'Kaydedilemedi' : 'Eklenemedi'}
      problem={resourceProblemMessage}
      unsaved={item !== null}
      initial={() => resourceForm(resource, initialScope(summary))}
      onSend={async (form, start) => {
        const adds = summary.can.manage || summary.subTeams.some((sub) => sub.canManage);
        if (!resource && !adds) return RESOURCES_CLOSED;
        if (!summary.can.manage && !form.scope.length) return 'Kimler için olduğunu seç.';
        if (!resource && form.kind === 'file' && item?.status === 'uploading') {
          return 'Dosyanın yüklenmesi bitsin.';
        }
        const result = resource
          ? resourceChanges(form, start)
          : newResourceBody(form, form.kind === 'file' ? item?.mediaId : undefined);
        if ('error' in result) return result.error;
        const { body } = result;
        if (!resource) {
          await sendOnce(body, {
            known,
            send: () => learningApi.createResource(teamId, body),
            find: async (before) =>
              (await learningApi.resources(teamId)).find(
                (row) => !before.includes(row.id) && sameResource(body, row),
              ) ?? null,
          });
          notify.success('Kaynak eklendi');
          onSaved();
        } else if (Object.keys(body).length) {
          await learningApi.updateResource(teamId, resource.id, body);
          notify.success('Kaynak kaydedildi');
          onSaved();
        } else onClose();
      }}
      onFailed={onFailed}
    >
      {(form, setForm) => (
        <>
          {resource ? null : (
            <label className="block space-y-1">
              <FieldLabel>Tür</FieldLabel>
              <Select
                value={form.kind}
                onChange={(event) => setForm({ ...form, kind: event.target.value as ResourceKind })}
              >
                {(['link', 'file', 'note'] as const).map((kind) => (
                  <option key={kind} value={kind}>
                    {RESOURCE_KIND_LABELS[kind]}
                  </option>
                ))}
              </Select>
            </label>
          )}
          {form.kind === 'file' && !resource ? (
            <FileUpload
              files={item ? [item] : []}
              maxFiles={1}
              accept={RESOURCE_ACCEPT}
              aria-label="Dosya yükle"
              rules={RESOURCE_FILE_RULES}
              onFiles={([file]) => {
                if (!file) return;
                void pick(file);
                if (!form.title.trim()) {
                  const title = file.name.replace(/\.[^.]+$/, '').slice(0, RESOURCE_TITLE_MAX);
                  setForm({ ...form, title });
                }
              }}
              onRemove={clear}
              onRetry={() => {
                if (item?.file) void pick(item.file);
              }}
            />
          ) : null}
          <TextField
            label="Başlık"
            value={form.title}
            onChange={(title) => setForm({ ...form, title })}
            maxLength={RESOURCE_TITLE_MAX}
            required
          />
          {form.kind === 'link' ? (
            <TextField
              label="Bağlantı"
              type="url"
              value={form.url}
              onChange={(url) => setForm({ ...form, url })}
              maxLength={LINK_MAX}
              placeholder="https://"
              required
            />
          ) : null}
          {form.kind === 'note' ? (
            <LongField
              label="Not"
              value={form.note}
              onChange={(note) => setForm({ ...form, note })}
              rows={10}
              maxLength={RESOURCE_NOTE_MAX}
            />
          ) : null}
          <TextField
            label="Etiketler (isteğe bağlı, virgülle ayır)"
            value={form.tags}
            onChange={(tags) => setForm({ ...form, tags })}
          />
          <ModuleSelect
            courses={courses}
            value={form.moduleId}
            onChange={(moduleId) => setForm({ ...form, moduleId })}
          />
          <ScopePicker
            summary={summary}
            value={form.scope}
            onChange={(scope) => setForm({ ...form, scope })}
          />
        </>
      )}
    </FormDrawer>
  );
}

/** Whether the Team's members add to its library too (core PUT /v1/groups/{id}/settings). */
export function LibrarySettingsDrawer({
  open,
  onClose,
  summary,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  summary: WorkspaceSummary;
  onSaved: () => void;
}) {
  const notify = useNotify();
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title="Kaynak ayarları"
      action="Kaydet"
      failure="Kaydedilemedi"
      problem={resourceProblemMessage}
      initial={() => summary.settings.memberResources !== false}
      onSend={async (memberResources) => {
        await identityApi.setTeamSettings(summary.team.id, { memberResources });
        notify.success('Ayar kaydedildi');
        onSaved();
      }}
      onFailed={() => undefined}
    >
      {(memberResources, setMemberResources) => (
        <Switch
          checked={memberResources}
          onChange={setMemberResources}
          label="Üyeler kaynak ekleyebilir"
        />
      )}
    </FormDrawer>
  );
}
