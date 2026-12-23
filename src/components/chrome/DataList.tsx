'use client';

import {
  DataList as List,
  cn,
  type DataListColumn,
  type DataListPartsProps,
  type DataListRowsProps,
} from '@skylab-kulubu/skylcn-ui';
import {
  isValidElement,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * The panel's row density (Entra's "compact" list, ~40px a two-line row): less
 * padding in the row, the title and the line under it set tight. skylcn-ui's
 * DataList draws ~52px rows; `comfortable` keeps them.
 */
const COMPACT = cn(
  '[&_[data-slot=data-list-row]]:py-1',
  '[&_[data-slot=data-list-title]_p]:leading-[18px]',
  '[&_[data-slot=data-list-title]_p+div]:mt-0',
  '[&_[data-slot=data-list-title]_p+div_span]:leading-4',
);

type Density = { density?: 'compact' | 'comfortable' };

/** The window's widths a column's `from` names (Tailwind's), narrowest first. */
const STEPS = ['base', 'sm', 'md', 'lg', 'xl'] as const;
const STEP_FROM_REM = [0, 40, 48, 64, 80];

/** What the column that takes the rest of the row (a record's name) keeps at least, in rem. */
const NAME_REM = 10;
/** Between two columns, and beside the row at both ends (skylcn-ui's gap-3 and px-3). */
const GAP_REM = 0.75;
const ROW_PADDING_REM = 1.5;

type Column = Pick<DataListColumn<unknown>, 'width' | 'from' | 'header'>;

const stepOf = (column: Column) => (column.from ? STEPS.indexOf(column.from) : 0);

function trackAt({ width }: Column, step: number): string {
  if (typeof width === 'string') return width;
  let track = width.base;
  for (const name of STEPS.slice(1, step + 1)) {
    if (name !== 'base') track = width[name] ?? track;
  }
  return track;
}

function trackRem(track: string): number {
  if (track.includes('fr')) return NAME_REM;
  // `minmax(0,12rem)` is meant to be 12rem; `auto` tells nothing
  const rem = [...track.matchAll(/([\d.]+)rem/g)].pop();
  return rem ? Number(rem[1]) : 0;
}

/** A column headed by a control (the box that picks the whole page) cannot be told under a name. */
const staysInRow = (column: Column) => isValidElement(column.header);

const shownAt = <C extends Column>(columns: readonly C[], at: number, step: number): C[] =>
  columns.filter((column) => stepOf(column) <= (staysInRow(column) ? step : at));

function hasRoom(columns: readonly Column[], widthsOf: number, rem: number): boolean {
  const tracks = columns.reduce((sum, column) => sum + trackRem(trackAt(column, widthsOf)), 0);
  return tracks + GAP_REM * (columns.length - 1) + ROW_PADDING_REM <= rem;
}

/**
 * The widest step whose columns leave the name room in a list `rem` wide, in a window at `step`.
 * `from` counts the window's width, but the menu beside the page, and a record's own menu beside
 * its lists, take theirs from the list: at 768px a list has a phone's width. `tight` when not even
 * the narrowest step's columns fit at the window's widths, though they do at a phone's.
 */
export function stepThatFits(columns: readonly Column[], step: number, rem: number) {
  for (let at = step; at >= 0; at -= 1) {
    if (hasRoom(shownAt(columns, at, step), step, rem)) return { fits: at, tight: false };
  }
  return { fits: 0, tight: hasRoom(shownAt(columns, 0, step), 0, rem) };
}

/** In a tight row: the name keeps its room, the other columns give theirs down to a phone's width. */
function tightTrack(column: Column, step: number): string {
  const [least, most] = [trackAt(column, 0), trackAt(column, step)];
  if (most.includes('fr')) return `minmax(${NAME_REM}rem,1fr)`;
  return trackRem(least) && trackRem(least) < trackRem(most) ? `minmax(${least},${most})` : most;
}

/** Nothing to say under the name: an empty cell or its dash. */
function isBlank(node: ReactNode): boolean {
  if (node === null || node === undefined || typeof node === 'boolean') return true;
  if (typeof node === 'string') return node.trim() === '' || node === '—';
  // An element without children draws something itself (a box to tick, a picture)
  return (
    isValidElement<{ children?: ReactNode }>(node) &&
    typeof node.type === 'string' &&
    'children' in node.props &&
    isBlank(node.props.children)
  );
}

/** The columns the row has no room for, under its name: each value with its column's header. */
function UnderName({ columns, row }: { columns: DataListColumn<unknown>[]; row: unknown }) {
  const facts = columns
    .map((column) => ({ column, value: column.cell?.(row) }))
    .filter(({ value }) => !isBlank(value));
  if (!facts.length) return null;
  return (
    <div
      data-slot="data-list-under-name"
      className={cn('mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5', TEXT_SECONDARY)}
    >
      {facts.map(({ column, value }) => (
        <div
          key={column.id}
          className={cn(
            'flex max-w-full min-w-0 flex-wrap items-center gap-x-1.5',
            // A long value goes under its header, then wraps, instead of being cut
            '[&_.truncate]:overflow-visible [&_.truncate]:whitespace-normal',
            column.interactive && 'pointer-events-auto relative z-10',
          )}
        >
          {column.header ? (
            <span className="text-subtle-foreground shrink-0">{column.header}</span>
          ) : null}
          {value}
        </div>
      ))}
    </div>
  );
}

/**
 * The columns the list has room for. One left out though the window is wide enough for its `from`
 * is written under the name; one below its `from` is the list's own to tell, as on phones.
 */
function useFittingColumns(columns: readonly DataListColumn<unknown>[], expands: boolean) {
  const [list, setList] = useState<HTMLElement | null>(null);
  const [{ step, fits, tight }, setRoom] = useState({ step: 0, fits: 0, tight: false });

  useLayoutEffect(() => {
    if (!list || typeof ResizeObserver === 'undefined') return;
    const all: Column[] = expands ? [{ width: '1.5rem' }, ...columns] : [...columns];
    const measure = () => {
      // Not laid out (a hidden tab): what it showed stays until it is
      if (!list.clientWidth) return;
      const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const now = STEP_FROM_REM.findLastIndex(
        (from) => window.matchMedia(`(min-width: ${from}rem)`).matches,
      );
      const next = { step: now, ...stepThatFits(all, now, list.clientWidth / root) };
      setRoom((was) =>
        was.step === next.step && was.fits === next.fits && was.tight === next.tight ? was : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [list, columns, expands]);

  const fitting = useMemo(() => {
    const name = columns.find((column) => trackAt(column, step).includes('fr'));
    if (!name || (fits === step && !tight)) return columns;
    const shown = shownAt(columns, fits, step);
    const under = shownAt(columns, step, step).filter((column) => !shown.includes(column));
    return shown.map((column) => {
      const width = tight ? tightTrack(column, step) : column.width;
      if (column !== name) return { ...column, width };
      return {
        ...column,
        width,
        // The row opens from the text under a name that has controls of its own
        className: cn(column.className, column.interactive && 'pointer-events-none'),
        cell: (row: unknown) => (
          <div className="min-w-0 flex-1">
            <div className={cn(column.interactive && 'pointer-events-auto')}>
              {column.cell?.(row)}
            </div>
            <UnderName columns={under} row={row} />
          </div>
        ),
      };
    });
  }, [columns, step, fits, tight]);

  return { ref: setList, columns: fitting };
}

/**
 * skylcn-ui's DataList at the panel's density: compact unless a list asks for room
 * (a picture in the row). Its header stays at the top while the rows scroll. A column
 * shows when both the window (its `from`) and the list are wide enough for it.
 * Every list of the panel draws through this one, so they read alike.
 */
export function DataList<T>(props: DataListRowsProps<T> & Density): ReactElement;
export function DataList(props: DataListPartsProps & Density): ReactElement;
export function DataList({
  density = 'compact',
  className,
  ...props
}: (DataListRowsProps<unknown> | DataListPartsProps) & Density) {
  const rows = props as DataListRowsProps<unknown>;
  const fitting = useFittingColumns(rows.columns, Boolean(rows.renderPanel));
  return (
    <List
      data-density={density}
      className={cn(density === 'compact' && COMPACT, className)}
      {...rows}
      {...fitting}
    />
  );
}
