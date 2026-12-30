'use client';

import {
  Button,
  CommandPalette,
  Kbd,
  useCommandShortcut,
  type CommandItem,
} from '@skylab-kulubu/skylcn-ui';
import { CalendarDays, CalendarPlus, FolderTree, Search, UserRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useNewEvent } from '@/components/scheduling/NewEventProvider';
import { eventsApi, type CoreEvent } from '@/lib/api/events';
import { identityApi, type Group, type Person } from '@/lib/api/identity';
import { isPrivileged } from '@/lib/auth/groups';
import { navIcon } from '@/lib/navigation/nav-icons';
import {
  eventSearchItems,
  groupSearchItems,
  PERSON_SEARCH_MIN,
  personSearchItems,
  SEARCH_LIMIT,
  type SearchItem,
} from '@/lib/navigation/search-items';
import { searchPages, type SidebarNavigationContext } from '@/lib/navigation/sidebar-nav';
import { leaveFor } from '@/lib/ui/use-unsaved-changes';
import type { UserDto } from '@/types/api';
import { SearchContext, useOpenSearch } from './search-context';

export { useOpenSearch } from './search-context';

const PLACEHOLDER = 'Sayfa, etkinlik ya da kişi ara';

const RECORD_ICON = {
  Etkinlikler: CalendarDays,
  Kişiler: UserRound,
  Gruplar: FolderTree,
} as const;

const noSubscription = () => () => {};
const onApple = () => /Mac|iPhone|iPad/.test(navigator.platform);

/** What the person may search besides the pages: the lists they can open from the sidebar. */
function searchScope(user: UserDto, pages: ReadonlyArray<{ href: string }>) {
  const hrefs = new Set(pages.map((page) => page.href));
  return {
    events: hrefs.has('/events'),
    people: hrefs.has('/users'),
    groups: hrefs.has('/groups') && isPrivileged(user.groups ?? []),
  };
}

/**
 * The records Ctrl+K finds: events and groups read once each time it opens and
 * matched here, people searched in core as the query is typed (as every person
 * picker does: from two characters, 250 ms after the last key).
 */
function useRecordSearch(
  open: boolean,
  query: string,
  scope: ReturnType<typeof searchScope>,
): SearchItem[] {
  const [events, setEvents] = useState<CoreEvent[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [people, setPeople] = useState<{ query: string; rows: Person[] }>({
    query: '',
    rows: [],
  });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    if (scope.events) {
      eventsApi
        .list(undefined, undefined, { drafts: true })
        .then((rows) => !cancelled && setEvents(rows))
        .catch(() => undefined);
    }
    if (scope.groups) {
      identityApi
        .listGroups()
        .then((rows) => !cancelled && setGroups(rows))
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [open, scope.events, scope.groups]);

  const personQuery = query.trim();
  const searchesPeople = open && scope.people && personQuery.length >= PERSON_SEARCH_MIN;
  useEffect(() => {
    if (!searchesPeople) return;
    let cancelled = false;
    const handle = window.setTimeout(() => {
      identityApi
        .searchPeople(personQuery, SEARCH_LIMIT)
        .then((rows) => !cancelled && setPeople({ query: personQuery, rows }))
        .catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [personQuery, searchesPeople]);

  return useMemo(
    () => [
      ...eventSearchItems(events, query),
      // An answer for an older query is not shown under a newer one
      ...(searchesPeople && people.query === personQuery
        ? personSearchItems(people.rows, personQuery)
        : []),
      ...groupSearchItems(groups, query),
    ],
    [events, groups, people, personQuery, query, searchesPeople],
  );
}

/**
 * The search box of the top bar: a wide box with Ctrl/⌘ K from lg, a magnifier under
 * it (`variant="icon"`). It only opens the palette; any number can be drawn.
 */
export function SearchTrigger({ variant = 'box' }: { variant?: 'box' | 'icon' }) {
  const open = useOpenSearch();
  const apple = useSyncExternalStore(noSubscription, onApple, () => false);
  if (!open) return null;
  if (variant === 'icon') {
    return (
      <Button
        variant="ghost"
        size="icon"
        onClick={open}
        aria-label="Ara"
        aria-keyshortcuts="Control+K Meta+K"
      >
        <Search />
      </Button>
    );
  }
  return (
    // Its name is its visible word, Ara (the shortcut keys beside it are hidden from it):
    // an aria-label would hide the text a voice user reads off the button (WCAG 2.5.3)
    <button
      type="button"
      onClick={open}
      aria-keyshortcuts="Control+K Meta+K"
      className="border-border-subtle bg-card/60 text-subtle-foreground hover:border-border hover:text-secondary-foreground focus-visible:ring-ring flex h-7 w-full items-center gap-2 rounded-md border px-2.5 text-[13px] outline-hidden transition-colors focus-visible:ring-2"
    >
      <Search className="size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-left">Ara</span>
      <span className="flex shrink-0 items-center gap-0.5" aria-hidden>
        <Kbd>{apple ? '⌘' : 'Ctrl'}</Kbd>
        <Kbd>K</Kbd>
      </span>
    </button>
  );
}

/**
 * The panel's search (Ctrl/⌘+K): every page the sidebar offers, and the events,
 * people and groups the person may open. Holds the palette once and lets every
 * SearchTrigger inside open it; with no children it draws one box.
 */
export function AdminSearch({
  user,
  navigationContext,
  children,
}: {
  user: UserDto;
  navigationContext: SidebarNavigationContext;
  children?: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // skylcn-ui's palette clears its text only when it closes itself (Esc, outside), not when a
  // result is picked: a new palette on every opening starts empty, as `query` does here
  const [openings, setOpenings] = useState(0);
  const show = useCallback(() => {
    setOpenings((n) => n + 1);
    setOpen(true);
  }, []);
  useCommandShortcut(show);

  const pages = useMemo(() => searchPages(user, navigationContext), [navigationContext, user]);
  const scope = useMemo(() => searchScope(user, pages), [pages, user]);
  const records = useRecordSearch(open, query, scope);
  const newEvent = useNewEvent();

  const items = useMemo<CommandItem[]>(
    () => [
      // core's event.create, as the events page's own button
      ...(newEvent.canCreate
        ? [
            {
              id: 'action:new-event',
              label: 'Yeni etkinlik',
              group: 'Eylemler',
              icon: CalendarPlus,
              keywords: 'oluştur ekle',
              onSelect: newEvent.open,
            },
          ]
        : []),
      ...pages.map((page) => ({
        id: page.href,
        label: page.label,
        group: 'Sayfalar',
        icon: navIcon(page.href),
        keywords: [page.section, page.keywords].filter(Boolean).join(' ') || undefined,
        href: page.href,
      })),
      ...records.map((record) => ({
        id: record.id,
        label: record.label,
        group: record.group,
        icon: RECORD_ICON[record.group as keyof typeof RECORD_ICON],
        keywords: record.keywords,
        shortcut: record.note,
        href: record.href,
      })),
    ],
    [newEvent, pages, records],
  );

  // skylcn-ui's palette keeps its query to itself; its input's change reaches here through
  // React's tree (the palette is a portal under this element). skylcn-ui should take an
  // onQueryChange for searches that ask a server.
  const onPaletteInput = (event: FormEvent<HTMLDivElement>) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.getAttribute('role') === 'combobox') {
      setQuery(target.value);
    }
  };

  return (
    <SearchContext.Provider value={show}>
      {children ?? <SearchTrigger />}
      <div className="contents" onChange={onPaletteInput}>
        <CommandPalette
          key={openings}
          items={items}
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) setQuery('');
          }}
          navigate={(href) => leaveFor(href, router.push)}
          placeholder={PLACEHOLDER}
        />
      </div>
    </SearchContext.Provider>
  );
}
