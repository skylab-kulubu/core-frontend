'use client';

import { FieldLabel } from '@/components/chrome/FieldLabel';
import { Select } from '@/components/chrome/Select';
import type { Course } from '@/lib/api/workspace-learning';
import { activeModules } from '@/lib/team-learning';

/** The courses' modules as a select's options, a group per course. */
export function ModuleOptions({ courses }: { courses: readonly Course[] }) {
  return courses.map((course) => {
    const modules = activeModules(course);
    return modules.length ? (
      <optgroup key={course.id} label={course.title}>
        {modules.map((row) => (
          <option key={row.id} value={row.id}>
            {row.title}
          </option>
        ))}
      </optgroup>
    ) : null;
  });
}

/** The module a task or a resource belongs to; not there while the Team has none. */
export function ModuleSelect({
  courses,
  value,
  onChange,
}: {
  courses: readonly Course[];
  /** '' for none. */
  value: string;
  onChange: (moduleId: string) => void;
}) {
  const known = courses.some((course) => activeModules(course).some((row) => row.id === value));
  if (!value && !courses.some((course) => activeModules(course).length)) return null;
  return (
    <label className="block space-y-1">
      <FieldLabel>Modül (isteğe bağlı)</FieldLabel>
      <Select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Yok</option>
        {value && !known ? <option value={value}>Bağlı modül</option> : null}
        <ModuleOptions courses={courses} />
      </Select>
    </label>
  );
}
