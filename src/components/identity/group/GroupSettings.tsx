'use client';

import { Radio, RadioGroup } from '@skylab-kulubu/skylcn-ui';
import { Plus, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { DangerSection, SettingsPage, SettingsSection } from '@/components/chrome/SettingsPage';
import { Switch } from '@/components/chrome/Switch';
import { TextArea } from '@/components/chrome/TextArea';
import { useGroupWorkspace } from '@/components/identity/group/GroupWorkspace';
import { TeamLogoField } from '@/components/identity/group/TeamLogoField';
import {
  identityApi,
  type Group,
  type TeamProfileChange,
  type TeamSettings,
} from '@/lib/api/identity';
import { useCapabilities } from '@/lib/capabilities-context';
import {
  coreProblemMessage,
  groupDeleteProblemMessage,
  groupWriteProblemMessage,
} from '@/lib/core-problems';
import {
  GROUP_TEXTS,
  GROUP_TOGGLES,
  TEAM_LOGO_ATTR,
  TEAM_SETTING_SECTION,
  buildGroupAttrs,
  competitionManagers,
  extraGroupAttrs,
  groupTextLength,
  groupTextProblem,
  isKnownGroupAttr,
  isRetiredGroupAttr,
  isTeamSettingAttr,
  isToggleOn,
  keptGroupAttrs,
  newsMemberAuthoring,
  type CompetitionManagers,
  type NewsMemberAuthoring,
} from '@/lib/group-attrs';
import { knowsSeries } from '@/lib/series-view';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';

/**
 * What all members may do once the Team's Competitions are theirs too (core docs/competitions.md
 * "Who"); publishing a result, and Series, only over a core that has them.
 */
const membersManageCompetitions = (publishes: boolean, hasSeries: boolean) =>
  hasSeries
    ? 'Tüm üyeler, alt ekiplerin üyeleri dahil, bu ekibin etkinliklerindeki yarışmaları açar, düzenler, yarışmacı ekler, puan girer, sonucu ilan eder ve yarışmayı ekibin serisine bağlar. Arşivleyemez, yarışmacının adını gizleyemez, seri ayarını değiştiremez.'
    : publishes
      ? 'Tüm üyeler, alt ekiplerin üyeleri dahil, bu ekibin etkinliklerindeki yarışmaları açar, düzenler, yarışmacı ekler, puan girer ve sonucu ilan eder. Arşivleyemez, yarışmacının adını gizleyemez.'
      : 'Tüm üyeler, alt ekiplerin üyeleri dahil, bu ekibin etkinliklerindeki yarışmaları açar, düzenler, yarışmacı ekler ve puan girer. Arşivleyemez.';

/** What all members may do once the Team's News are theirs to write too (core docs/news-workflow.md "Who"). */
const MEMBERS_WRITE_NEWS =
  "Tüm üyeler bu ekip adına haber ve duyuru taslağı yazar. Üyelerin yazdığı haberler önce liderlere, sonra YK'ya gider.";

/** Why a reader who does not manage the Team sees its settings read-only (core: Manages or Privileged). */
const SETTINGS_READ_ONLY =
  'Bu ayarları ekibin liderleri ve koordinatörleri, üst ekiplerin liderleri ve YK değiştirir.';

/** core's managed tree could not be read: whether the reader may change the settings is unknown. */
const SETTINGS_UNKNOWN = 'Yetkin okunamadı; sayfayı yenile.';

const DELETE_TEXT =
  'Yalnız üyesi, alt grubu ve bağlı kaydı olmayan gruplar silinebilir. Silme geri alınamaz; grup kodu bir daha kullanılamaz.';

/** core refused the Group's own save; the words are the panel's, said in the bar. */
class SaveRefused extends Error {}

type Extra = { key: string; value: string };

type Form = {
  name: string;
  toggles: Record<string, boolean>;
  texts: Record<string, string>;
  /** The logo's Media; '' without one. */
  logo: string;
  /** The attributes no field above holds, as typed (Gelişmiş). */
  extra: Extra[];
  competition: CompetitionManagers;
  news: NewsMemberAuthoring;
};

/** The Group's texts as they are stored. */
function textsOf(group: Group): Record<string, string> {
  return Object.fromEntries(GROUP_TEXTS.map((row) => [row.key, group.attributes?.[row.key] ?? '']));
}

function formOf(group: Group): Form {
  return {
    name: group.name,
    toggles: Object.fromEntries(
      GROUP_TOGGLES.map((row) => [row.key, isToggleOn(group.attributes, row.key)]),
    ),
    texts: textsOf(group),
    logo: group.attributes?.[TEAM_LOGO_ATTR] ?? '',
    extra: Object.entries(extraGroupAttrs(group.attributes))
      .filter(([key]) => !isKnownGroupAttr(key))
      .map(([key, value]) => ({ key, value })),
    competition: competitionManagers(group.attributes),
    news: newsMemberAuthoring(group.attributes),
  };
}

/** The rows added, changed or taken away here, over `saved`. */
function carryExtra(typed: Extra[], before: Extra[], saved: Extra[]): Extra[] {
  const named = (rows: Extra[], key: string) => rows.find((row) => row.key === key);
  const here = typed.filter((row) => named(before, row.key)?.value !== row.value);
  const gone = before.filter((row) => !named(typed, row.key));
  return [
    ...saved.filter((row) => !named(gone, row.key)).map((row) => named(here, row.key) ?? row),
    ...here.filter((row) => !named(saved, row.key)),
  ];
}

/** `typed` over `saved`, for every field that differs from `before`. */
function carry(typed: Form, before: Form, saved: Form): Form {
  const pick = <T,>(was: T, now: T, next: T): T =>
    JSON.stringify(now) === JSON.stringify(was) ? next : now;
  const each = <T,>(was: Record<string, T>, now: Record<string, T>, next: Record<string, T>) =>
    Object.fromEntries(
      Object.entries(next).map(([key, value]) => [key, pick(was[key], now[key], value)]),
    );
  return {
    name: pick(before.name, typed.name, saved.name),
    toggles: each(before.toggles, typed.toggles, saved.toggles),
    texts: each(before.texts, typed.texts, saved.texts),
    logo: pick(before.logo, typed.logo, saved.logo),
    extra: carryExtra(typed.extra, before.extra, saved.extra),
    competition: pick(before.competition, typed.competition, saved.competition),
    news: pick(before.news, typed.news, saved.news),
  };
}

/** Why a typed extra attribute cannot be kept; null when it can. */
function extraProblem(rows: readonly Extra[]): string | null {
  const keys = rows.map((row) => row.key.trim()).filter(Boolean);
  for (const key of keys) {
    if (isTeamSettingAttr(key))
      return `${key}: bu ayar ${TEAM_SETTING_SECTION[key as keyof typeof TEAM_SETTING_SECTION]} bölümünde.`;
    if (key === TEAM_LOGO_ATTR) return `${key}: logo buradan değiştirilemez.`;
    if (isRetiredGroupAttr(key)) return `${key}: bu ayar kaldırıldı.`;
    if (isKnownGroupAttr(key)) return `${key}: bu alan yukarıdaki bölümlerde.`;
  }
  if (new Set(keys).size !== keys.length) return 'Aynı anahtar iki kez yazılmış.';
  return null;
}

/**
 * Whether core takes a Team's names, descriptions and logo on their own
 * (PATCH /v1/groups/{id}/profile); an older core does not, and the page stays as it was.
 */
function useTeamProfileRoute(id: string, wanted: boolean): boolean {
  const [there, setThere] = useState(false);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void identityApi.hasTeamProfile(id).then((answer) => live && setThere(answer));
    return () => {
      live = false;
    };
  }, [id, wanted]);
  return wanted && there;
}

const onOneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ');

/**
 * core keeps a Team's description on one line. The field itself is changed, so that
 * the caret stays where the reader types.
 */
function keepOneLine(field: HTMLTextAreaElement) {
  const text = onOneLine(field.value);
  if (text === field.value) return;
  const caret = onOneLine(field.value.slice(0, field.selectionStart)).length;
  field.value = text;
  field.setSelectionRange(caret, caret);
}

/** One of the Group's texts; `counted` shows how much of core's limit it takes. */
function GroupText({
  row,
  value,
  counted,
  disabled,
  onChange,
}: {
  row: (typeof GROUP_TEXTS)[number];
  value: string;
  counted: boolean;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const length = groupTextLength(value);
  const over = counted && length > row.max;
  const field = { id, value, disabled, 'aria-invalid': over || undefined };
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id}>
          <FieldLabel>{row.label}</FieldLabel>
        </label>
        {counted ? (
          <span
            className={`tabular-nums ${TEXT_SECONDARY} ${over ? 'text-destructive' : 'text-subtle-foreground'}`}
          >
            {`${length}/${row.max}`}
          </span>
        ) : null}
      </div>
      {row.multiline ? (
        <TextArea
          {...field}
          rows={3}
          onChange={(e) => {
            if (counted) keepOneLine(e.target);
            onChange(e.target.value);
          }}
        />
      ) : (
        <Field {...field} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}

/**
 * Ayarlar: the Group's names, description, logo, visibility, a Team's Competition
 * managers and its other attributes, saved together with one Kaydet; deleting
 * the Group last. Privileged writers change the Group (group.write); a Team's
 * managers change its names, description, logo and settings (core's team.settings).
 */
export function GroupSettings() {
  const { id, group, isTeam, managed, managedGroups, canWrite, reload } = useGroupWorkspace();
  const router = useRouter();
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const saved = useMemo(() => formOf(group), [group]);
  const [form, setForm] = useState<Form>(saved);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const read = useRef(saved);
  // What stays typed over the Group read after a save: what is typed since, or what a save that
  // went through halfway did not write
  const unwritten = useRef<((typed: Form, fresh: Form) => Form) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const capabilities = useCapabilities();
  // Haber yazabilenler only while core's News workflow is on: core takes it only then
  const newsOn = capabilities.status === 'ready' && capabilities.data.news?.mode === 'on';
  // core sends the key, yes or no, once it publishes Competition results
  const competitionText = membersManageCompetitions(
    capabilities.status === 'ready' &&
      'competition.publish' in (capabilities.data.otherTeams?.can ?? {}),
    knowsSeries(capabilities),
  );

  useEffect(() => {
    const before = read.current;
    read.current = saved;
    const keep = unwritten.current;
    unwritten.current = null;
    // Read again without a save (Yenile): everything typed stays
    setForm((typed) => (keep ? keep(typed, saved) : carry(typed, before, saved)));
  }, [saved]);

  // A Team's settings show to whoever reads the Team; whoever manages it (its
  // Leader, one above: core's team.settings; Privileged: group.write) changes them
  const settingsWrite = isTeam && (canWrite || managed?.can?.['team.settings'] === true);
  const settingsKnown = canWrite || managedGroups.status !== 'loading';
  // The same people change the Team's names, description and logo, on core's own route for them
  const profileRoute = useTeamProfileRoute(id, settingsWrite);
  const textsWrite = canWrite || profileRoute;
  const changedTexts = GROUP_TEXTS.filter((row) => form.texts[row.key] !== saved.texts[row.key]);
  const profileDirty = profileRoute && (changedTexts.length > 0 || form.logo !== saved.logo);
  const groupDirty =
    form.name !== saved.name ||
    JSON.stringify([form.toggles, form.extra]) !== JSON.stringify([saved.toggles, saved.extra]) ||
    (!profileRoute && changedTexts.length > 0);
  const competitionDirty = form.competition !== saved.competition;
  const newsDirty = newsOn && form.news !== saved.news;
  const settingsDirty = competitionDirty || newsDirty;
  const dirty = (canWrite && groupDirty) || profileDirty || (settingsWrite && settingsDirty);

  async function write() {
    setSaving(true);
    setError(null);
    unwritten.current = null;
    let groupWritten = false;
    let profileWritten = false;
    try {
      if (canWrite && groupDirty) {
        const extra = Object.fromEntries(
          form.extra
            .filter((row) => row.key.trim())
            .map((row) => [row.key.trim(), row.value] as const),
        );
        try {
          // The save replaces every attribute: what is not changed here goes as it is now, not as
          // the page read it (a manager may have changed the logo or a text meanwhile)
          const now = await identityApi.getGroup(id, true);
          await identityApi.updateGroup(id, {
            name: form.name.trim(),
            attributes: buildGroupAttrs({
              toggles: form.toggles,
              texts: profileRoute ? textsOf(now) : form.texts,
              extra: { ...keptGroupAttrs(now.attributes), ...extra },
            }),
          });
        } catch (err) {
          throw new SaveRefused(groupWriteProblemMessage(err, 'save', 'Kaydedilemedi'));
        }
        groupWritten = true;
      }
      if (profileDirty) {
        const change: TeamProfileChange = {};
        for (const row of changedTexts) change[row.field] = form.texts[row.key].trim() || null;
        if (form.logo !== saved.logo) change.logoMediaId = form.logo || null;
        await identityApi.setTeamProfile(id, change);
        profileWritten = true;
      }
      if (settingsWrite && settingsDirty) {
        // Only what changed: a field left out keeps its value
        const settings: Partial<TeamSettings> = {};
        if (competitionDirty) settings.competitionManagers = form.competition;
        if (newsDirty) settings.newsMemberAuthoring = form.news;
        await identityApi.setTeamSettings(id, settings);
      }
      notify.success('Ayarlar kaydedildi');
      unwritten.current = (typed, fresh) => carry(typed, form, fresh);
      await reload();
    } catch (err) {
      if (groupWritten || profileWritten) {
        unwritten.current = (typed, fresh) => ({
          ...fresh,
          ...(profileDirty && !profileWritten
            ? {
                texts: {
                  ...fresh.texts,
                  ...Object.fromEntries(changedTexts.map((row) => [row.key, typed.texts[row.key]])),
                },
                logo: form.logo !== saved.logo ? typed.logo : fresh.logo,
              }
            : {}),
          competition: competitionDirty ? typed.competition : fresh.competition,
          news: newsDirty ? typed.news : fresh.news,
        });
        await reload();
      }
      throw err;
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    setError(null);
    if (!form.name.trim()) {
      setError('Grup kodu boş olamaz.');
      return;
    }
    const problem = extraProblem(form.extra);
    if (problem) {
      setError(problem);
      return;
    }
    // Before the first write: a text core refuses must not leave the rest saved without it
    const refused = profileRoute
      ? changedTexts.map((row) => groupTextProblem(row, form.texts[row.key])).find(Boolean)
      : null;
    if (refused) {
      setError(refused);
      return;
    }
    const widensCompetition = competitionDirty && form.competition === 'members';
    const widensNews = newsDirty && form.news === 'members';
    if (settingsWrite && (widensCompetition || widensNews)) {
      // Widening asks first; core writes it only on the confirmed answer
      confirm({
        title:
          widensCompetition && widensNews
            ? `${group.name} ekibinde yarışmalar ve haberler tüm üyelere açılsın mı?`
            : widensNews
              ? `${group.name} ekibinin haberlerini tüm üyeler yazsın mı?`
              : `${group.name} ekibinin yarışmalarını tüm üyeler yönetsin mi?`,
        description: [
          widensCompetition ? competitionText : null,
          widensNews ? MEMBERS_WRITE_NEWS : null,
        ]
          .filter(Boolean)
          .join(' '),
        actionLabel: 'Tüm üyelere aç',
        destructive: false,
        onConfirm: write,
        failure: (err) =>
          err instanceof SaveRefused ? err.message : coreProblemMessage(err, 'Kaydedilemedi'),
      });
      return;
    }
    try {
      await write();
    } catch (err) {
      if (err instanceof SaveRefused) {
        setError(err.message);
        return;
      }
      throw err;
    }
  }

  const set = (change: Partial<Form>) => setForm((current) => ({ ...current, ...change }));
  const textFields = (multiline: boolean) =>
    GROUP_TEXTS.filter((row) => row.multiline === multiline).map((row) => (
      <GroupText
        key={row.key}
        row={row}
        value={form.texts[row.key] ?? ''}
        counted={profileRoute}
        disabled={!textsWrite}
        onChange={(value) =>
          setForm((current) => ({ ...current, texts: { ...current.texts, [row.key]: value } }))
        }
      />
    ));

  return (
    <SettingsPage
      dirty={dirty}
      uploading={uploading}
      saving={saving}
      error={error}
      onSave={save}
      onDiscard={() => {
        unwritten.current = null;
        setForm(saved);
        setError(null);
      }}
    >
      <SettingsSection title="Ad">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 sm:col-span-2">
            <FieldLabel>Grup kodu</FieldLabel>
            <Field
              value={form.name}
              disabled={!canWrite}
              onChange={(e) => set({ name: e.target.value })}
              required
            />
          </label>
          {textFields(false)}
        </div>
      </SettingsSection>
      <SettingsSection title="Açıklama">
        <div className="grid gap-3">{textFields(true)}</div>
      </SettingsSection>
      {profileRoute ? (
        <SettingsSection title="Logo">
          <TeamLogoField
            mediaId={form.logo}
            disabled={saving}
            uploading={uploading}
            onUploading={setUploading}
            onChange={(logo) => setForm((current) => ({ ...current, logo }))}
          />
        </SettingsSection>
      ) : null}
      <SettingsSection title="Görünürlük ve kapı">
        <fieldset disabled={!canWrite} className="space-y-2">
          {GROUP_TOGGLES.map((row) => (
            <Switch
              key={row.key}
              checked={Boolean(form.toggles[row.key])}
              onChange={(checked) => set({ toggles: { ...form.toggles, [row.key]: checked } })}
              label={row.label}
              hint={row.hint}
            />
          ))}
        </fieldset>
      </SettingsSection>
      {isTeam ? (
        <SettingsSection title="Yarışmalar">
          {settingsKnown && !settingsWrite ? (
            <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
              {managedGroups.status === 'failed' ? SETTINGS_UNKNOWN : SETTINGS_READ_ONLY}
            </p>
          ) : null}
          <div className="space-y-2">
            <span id="competition-managers" className={`${TEXT_SECONDARY} font-medium`}>
              Yarışmaları kim yönetir
            </span>
            <RadioGroup
              aria-labelledby="competition-managers"
              value={form.competition}
              disabled={!settingsWrite || saving}
              onValueChange={(value: unknown) =>
                set({ competition: value === 'members' ? 'members' : 'leaders' })
              }
            >
              <Radio value="leaders" label="Liderler ve koordinatörler (varsayılan)" />
              <Radio value="members" label="Tüm üyeler" description={competitionText} />
            </RadioGroup>
          </div>
        </SettingsSection>
      ) : null}
      {isTeam && newsOn ? (
        <SettingsSection title="Haberler">
          {settingsKnown && !settingsWrite ? (
            <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
              {managedGroups.status === 'failed' ? SETTINGS_UNKNOWN : SETTINGS_READ_ONLY}
            </p>
          ) : null}
          <div className="space-y-2">
            <span id="news-authors" className={`${TEXT_SECONDARY} font-medium`}>
              Haber yazabilenler
            </span>
            <RadioGroup
              aria-labelledby="news-authors"
              value={form.news}
              disabled={!settingsWrite || saving}
              onValueChange={(value: unknown) =>
                set({ news: value === 'members' ? 'members' : 'leaders' })
              }
            >
              <Radio value="leaders" label="Liderler ve koordinatörler (varsayılan)" />
              <Radio value="members" label="Tüm üyeler" description={MEMBERS_WRITE_NEWS} />
            </RadioGroup>
          </div>
        </SettingsSection>
      ) : null}
      {canWrite ? (
        <SettingsSection
          title="Gelişmiş"
          action={
            <button
              type="button"
              className={`text-skylab-300 hover:text-foreground ${TEXT_SECONDARY}`}
              aria-expanded={advanced}
              onClick={() => setAdvanced((open) => !open)}
            >
              {advanced ? 'Gizle' : `Göster (${form.extra.length})`}
            </button>
          }
        >
          {advanced ? (
            <div className="space-y-2">
              {form.extra.map((row, index) => (
                <div key={index} className="flex items-end gap-2">
                  <label className="block min-w-0 flex-1 space-y-1">
                    <FieldLabel>Anahtar</FieldLabel>
                    <Field
                      value={row.key}
                      onChange={(e) =>
                        set({
                          extra: form.extra.map((item, at) =>
                            at === index ? { ...item, key: e.target.value } : item,
                          ),
                        })
                      }
                    />
                  </label>
                  <label className="block min-w-0 flex-1 space-y-1">
                    <FieldLabel>Değer</FieldLabel>
                    <Field
                      value={row.value}
                      onChange={(e) =>
                        set({
                          extra: form.extra.map((item, at) =>
                            at === index ? { ...item, value: e.target.value } : item,
                          ),
                        })
                      }
                    />
                  </label>
                  <ActionButton
                    icon={X}
                    label={`${row.key || 'Satır'}: kaldır`}
                    onClick={() => set({ extra: form.extra.filter((_, at) => at !== index) })}
                  />
                </div>
              ))}
              <ActionButton
                icon={Plus}
                label="Öznitelik ekle"
                showLabel
                onClick={() => set({ extra: [...form.extra, { key: '', value: '' }] })}
              />
            </div>
          ) : null}
        </SettingsSection>
      ) : null}
      {canWrite ? (
        <DangerSection
          title="Grubu sil"
          actionLabel="Grubu sil"
          confirm={{
            title: `${group.name} silinsin mi?`,
            description: DELETE_TEXT,
            actionLabel: 'Grubu sil',
            onConfirm: async () => {
              await identityApi.deleteGroup(group.id);
              notify.success('Grup silindi');
              router.push('/groups');
            },
            failure: groupDeleteProblemMessage,
          }}
        />
      ) : null}
      {confirmDialog}
    </SettingsPage>
  );
}
