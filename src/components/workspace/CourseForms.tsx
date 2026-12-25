'use client';

import { FieldLabel } from '@/components/chrome/FieldLabel';
import { Select } from '@/components/chrome/Select';
import { DatePicker } from '@/components/forms/DatePicker';
import { FormDrawer, LongField, TextField, useSendOnce } from '@/components/workspace/FormDrawer';
import { ScopePicker, initialScope } from '@/components/workspace/MeetingForms';
import {
  learningApi,
  type Course,
  type CourseInput,
  type CourseModule,
  type ModuleCompletion,
  type ModuleInput,
} from '@/lib/api/workspace-learning';
import type { WorkspaceSummary } from '@/lib/api/workspaces';
import {
  COMPLETION_LABELS,
  COURSE_SUMMARY_MAX,
  COURSE_TITLE_MAX,
  courseBody,
  courseForm,
  learningProblemMessage,
  moduleBody,
  moduleForm,
} from '@/lib/team-learning';
import { useNotify } from '@/lib/ui/use-notify';

/** A course, new or changed (core POST …/courses, PATCH …/courses/{id}). */
export function CourseDrawer({
  open,
  onClose,
  summary,
  course = null,
  known = [],
  onSaved,
  onFailed,
}: {
  open: boolean;
  onClose: () => void;
  summary: WorkspaceSummary;
  course?: Course | null;
  /** The courses already there, for a new one. */
  known?: readonly string[];
  onSaved: (course: Course) => void;
  onFailed: () => void;
}) {
  const notify = useNotify();
  const teamId = summary.team.id;
  const sendOnce = useSendOnce<CourseInput, Course>();
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={course ? 'Kursu düzenle' : 'Kurs ekle'}
      action={course ? 'Kaydet' : 'Ekle'}
      failure={course ? 'Kaydedilemedi' : 'Eklenemedi'}
      problem={learningProblemMessage}
      initial={() => courseForm(course, initialScope(summary))}
      onSend={async (form, start) => {
        if (!summary.can.manage && !form.scope.length) return 'Kimler için olduğunu seç.';
        const result = courseBody(form, course ? start : null);
        if ('error' in result) return result.error;
        const { body } = result;
        if (!course) {
          const created = await sendOnce(body, {
            known,
            send: () => learningApi.createCourse(teamId, body),
            find: async (before) =>
              (await learningApi.courses(teamId)).find(
                (row) => !before.includes(row.id) && row.title === body.title,
              ) ?? null,
          });
          notify.success('Kurs eklendi');
          onSaved(created);
        } else if (Object.keys(body).length) {
          const saved = await learningApi.updateCourse(teamId, course.id, body);
          notify.success('Kurs kaydedildi');
          onSaved(saved);
        } else onClose();
      }}
      onFailed={onFailed}
    >
      {(form, setForm) => (
        <>
          <TextField
            label="Başlık"
            value={form.title}
            onChange={(title) => setForm({ ...form, title })}
            maxLength={COURSE_TITLE_MAX}
            required
          />
          <LongField
            label="Açıklama (isteğe bağlı)"
            value={form.summary}
            onChange={(text) => setForm({ ...form, summary: text })}
            maxLength={COURSE_SUMMARY_MAX}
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

/** A module, new (at the end) or changed (core POST …/modules, PATCH …/modules/{id}). */
export function ModuleDrawer({
  open,
  onClose,
  course,
  module = null,
  onSaved,
  onFailed,
}: {
  open: boolean;
  onClose: () => void;
  course: Course;
  module?: CourseModule | null;
  /** The whole course, as core answers a module's write. */
  onSaved: (course: Course) => void;
  onFailed: () => void;
}) {
  const notify = useNotify();
  const teamId = course.teamId;
  const sendOnce = useSendOnce<ModuleInput, Course>();
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={module ? 'Modülü düzenle' : 'Modül ekle'}
      action={module ? 'Kaydet' : 'Ekle'}
      failure={module ? 'Kaydedilemedi' : 'Eklenemedi'}
      problem={learningProblemMessage}
      initial={() => moduleForm(module)}
      onSend={async (form, start) => {
        const result = moduleBody(form, module ? start : null);
        if ('error' in result) return result.error;
        const { body } = result;
        if (!module) {
          const added = await sendOnce(body, {
            known: course.modules.map((row) => row.id),
            send: () => learningApi.createModule(teamId, course.id, body),
            find: async (before) =>
              (await learningApi.courses(teamId)).find(
                (row) =>
                  row.id === course.id &&
                  row.modules.some((m) => !before.includes(m.id) && m.title === body.title),
              ) ?? null,
          });
          notify.success('Modül eklendi');
          onSaved(added);
        } else if (Object.keys(body).length) {
          const saved = await learningApi.updateModule(teamId, module.id, body);
          notify.success('Modül kaydedildi');
          onSaved(saved);
        } else onClose();
      }}
      onFailed={onFailed}
    >
      {(form, setForm) => (
        <>
          <TextField
            label="Başlık"
            value={form.title}
            onChange={(title) => setForm({ ...form, title })}
            maxLength={COURSE_TITLE_MAX}
            required
          />
          <LongField
            label="Açıklama (isteğe bağlı)"
            value={form.summary}
            onChange={(text) => setForm({ ...form, summary: text })}
            maxLength={COURSE_SUMMARY_MAX}
          />
          <DatePicker
            label="Tarih (isteğe bağlı)"
            mode="date"
            value={form.startsOn}
            onChange={(startsOn) => setForm({ ...form, startsOn })}
          />
          <label className="block space-y-1">
            <FieldLabel>Tamamlanma</FieldLabel>
            <Select
              value={form.completion}
              onChange={(event) =>
                setForm({ ...form, completion: event.target.value as ModuleCompletion })
              }
            >
              {(['manual', 'task'] as const).map((way) => (
                <option key={way} value={way}>
                  {COMPLETION_LABELS[way]}
                </option>
              ))}
            </Select>
          </label>
        </>
      )}
    </FormDrawer>
  );
}
