'use client';

import { Progress, cn } from '@skylab-kulubu/skylcn-ui';
import { GraduationCap, Plus, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ListBody, useListFitsScreen } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState } from '@/components/chrome/PageState';
import { CourseDrawer } from '@/components/workspace/CourseForms';
import {
  LeaveForTeamPage,
  WorkspaceSummaryNotice,
  useTeamWorkspace,
} from '@/components/workspace/TeamWorkspace';
import { learningApi, type Course } from '@/lib/api/workspace-learning';
import {
  activeModules,
  courseHref,
  learningIsOff,
  learningProblemMessage,
} from '@/lib/team-learning';
import { managesSomething, scopeLabel } from '@/lib/team-workspace';
import { useRefreshOnReturn } from '@/lib/use-refresh-on-return';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

type View = 'active' | 'archived';

function CourseCard({ course, scope }: { course: Course; scope: string }) {
  const total = activeModules(course).length;
  return (
    <li className="border-border-subtle bg-card hover:border-border-strong relative flex min-w-0 flex-col gap-3 rounded-lg border p-4">
      <div className="min-w-0">
        <h2 className="text-foreground-strong font-semibold break-words">
          <Link
            href={courseHref(course.teamId, course.id)}
            // The whole card opens the course
            className="focus-visible:after:ring-ring outline-hidden after:absolute after:inset-0 after:rounded-lg hover:underline focus-visible:after:ring-2"
          >
            {course.title}
          </Link>
        </h2>
        <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
          {scope} · {total} modül
        </p>
      </div>
      {course.can.complete && total ? (
        <Progress
          className="mt-auto"
          value={Math.round((course.completed / total) * 100)}
          label={`${course.completed} / ${total} modül`}
          showValue
        />
      ) : null}
    </li>
  );
}

/** Öğrenme: the Team's courses, each with how far the reader is; a manager adds one here. */
export default function LearningPage() {
  const workspace = useTeamWorkspace();
  const router = useRouter();
  const fits = useListFitsScreen();
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('active');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const teamId = workspace?.teamId ?? '';
  const summary = workspace?.summary ?? null;
  const manages = managesSomething(summary);

  const load = useCallback(async () => {
    if (!teamId) return;
    try {
      // core leaves the archived ones out for whom they are not
      setCourses(await learningApi.courses(teamId, true));
      setOff(false);
      setError(null);
    } catch (cause) {
      setOff(learningIsOff(cause));
      setError(learningProblemMessage(cause, 'Kurslar yüklenemedi'));
    }
  }, [teamId]);

  useEffect(() => {
    void load();
  }, [load]);
  useRefreshOnReturn(() => void load());

  if (!workspace) return <LeaveForTeamPage />;
  if (off) return <EmptyState kind="first-use" title="Öğrenme henüz açık değil" />;

  const all = courses ?? [];
  const archived = all.filter((course) => course.archivedAt);
  const active = all.filter((course) => !course.archivedAt);
  const q = query.trim().toLocaleLowerCase('tr-TR');
  const shown = (view === 'active' ? active : archived).filter(
    (course) => !q || course.title.toLocaleLowerCase('tr-TR').includes(q),
  );
  const views: Array<{ value: View; label: string; count: number }> = [
    { value: 'active', label: 'Kurslar', count: active.length },
    { value: 'archived', label: 'Arşiv', count: archived.length },
  ];

  return (
    <div className={cn('flex min-w-0 flex-col gap-4', fits && 'md:min-h-0 md:flex-1')}>
      <WorkspaceSummaryNotice workspace={workspace} />
      <CommandBar label="Öğrenme komutları">
        {manages && summary ? (
          <Command primary icon={Plus} label="Kurs ekle" onClick={() => setAdding(true)} />
        ) : null}
        <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
      </CommandBar>

      <ListToolbar<View>
        query={query}
        onQuery={setQuery}
        placeholder="Kurs ara"
        searchLabel="Kurs ara"
        views={archived.length || view === 'archived' ? views : undefined}
        view={view}
        onView={setView}
        viewsLabel="Kurslar"
      />

      <ListBody label="Kurslar">
        {error ? (
          <EmptyState kind="failed" title={error} onRetry={() => void load()} />
        ) : !courses ? (
          <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>
        ) : shown.length ? (
          <ul aria-label="Kurslar" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((course) => (
              <CourseCard
                key={course.id}
                course={course}
                scope={scopeLabel(course.scope, summary)}
              />
            ))}
          </ul>
        ) : (
          <EmptyState
            kind={q ? 'no-results' : 'first-use'}
            title={q ? undefined : view === 'active' ? 'Kurs yok' : 'Arşiv boş'}
            action={
              manages && summary && !q && view === 'active' ? (
                <Command icon={GraduationCap} label="Kurs ekle" onClick={() => setAdding(true)} />
              ) : undefined
            }
            onClear={() => setQuery('')}
          />
        )}
      </ListBody>

      {summary && manages ? (
        <CourseDrawer
          open={adding}
          onClose={() => setAdding(false)}
          summary={summary}
          known={all.map((course) => course.id)}
          onSaved={(course) => {
            setAdding(false);
            router.push(courseHref(teamId, course.id));
          }}
          onFailed={() => void load()}
        />
      ) : null}
    </div>
  );
}
