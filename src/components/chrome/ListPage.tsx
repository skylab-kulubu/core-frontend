'use client';

import {
  AppShellFill,
  BulkBar,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  IconButton,
  cn,
  type DataListColumn,
} from '@skylab-kulubu/skylcn-ui';
import Link from 'next/link';
import { MoreHorizontal, X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Pagination } from '@/components/chrome/Pagination';
import { Select } from '@/components/chrome/Select';
import { PAGE_SIZES } from '@/lib/ui/page-sizes';
import { PageHeader } from '@/components/layout/PageHeader';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * A list page (Entra "All users", Azure "All resources"), top to bottom: the title,
 * the command bar, an optional line of figures that filter, the toolbar, the list and its
 * footer. The row's side panel can sit anywhere inside; it draws over the page.
 *
 * From md the page fits the screen, as SkyForms' lists do: it takes the content panel's
 * height (skylcn-ui's AppShellFill), the list scrolls inside under its header, and the
 * count and the pages stay at the foot. On phones the page scrolls as usual.
 *
 * ```tsx
 * <ListPage
 *   title="Duyurular"
 *   commands={
 *     selection.count ? (
 *       <SelectionBar count={selection.count} onClear={selection.clear}>
 *         <Command icon={Mail} label="E-posta" onClick={mailChosen} />
 *       </SelectionBar>
 *     ) : (
 *       <CommandBar label="Duyuru komutları">
 *         <Command primary icon={Plus} label="Duyuru ekle" href="/announcements/new" />
 *         <RefreshCommand onClick={reload} />
 *       </CommandBar>
 *     )
 *   }
 *   summary={<SummaryStrip items={…} />}
 *   toolbar={<ListToolbar query={params.q} onQuery={(q) => setParams({ q })} commitDelay={250} … />}
 *   footer={<ListFooter total={rows.length} page={paged.page} totalPages={paged.totalPages} onPage={(page) => setParams({ page })} />}
 * >
 *   <DataList … />
 * </ListPage>
 * ```
 */
export function ListPage({
  title,
  badge,
  commands,
  summary,
  toolbar,
  footer,
  paging,
  children,
  className,
}: {
  title: ReactNode;
  /** At most one status badge beside the title. */
  badge?: ReactNode;
  /**
   * The command bar under the title: the object pages' CommandBar, Command and
   * CommandMenu (chrome/object-page/CommandBar), or SelectionBar while rows are chosen.
   */
  commands?: ReactNode;
  /** The SummaryStrip, when the figures help. */
  summary?: ReactNode;
  /** The ListToolbar. */
  toolbar?: ReactNode;
  /** The ListFooter: the count and the pages. Left out when `paging` is given. */
  footer?: ReactNode;
  /**
   * The list's pages: drawn above it, at the end of the toolbar's row, and under it
   * with the page size (25 / 50 / 100). Keep `page` and `pageSize` in the address
   * (useListParams' `page` and `size`).
   */
  paging?: ListPaging;
  children: ReactNode;
  className?: string;
}) {
  const fits = useContext(FitsScreen);
  return (
    <ListPageFrame className={className}>
      <div className="flex shrink-0 flex-col gap-3">
        <PageHeader title={title} badge={badge} />
        {commands}
      </div>
      {summary ? <div className="shrink-0">{summary}</div> : null}
      {/* min-h-0 lets the list's box shrink to the room left (a flex item keeps its content's
          height otherwise); the box keeps a floor of its own, and below it the page runs on */}
      <section className={cn('flex flex-col gap-3', fits && 'md:min-h-0 md:flex-1')}>
        {paging ? (
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
            <div className="min-w-0 flex-1">{toolbar}</div>
            {/* A page that fits the screen keeps its pages in sight at the foot; the top
                pager is for phones, where the list runs down the page */}
            <ListPager {...paging} placement="top" className={fits ? 'md:hidden' : undefined} />
          </div>
        ) : (
          toolbar
        )}
        <ListBody label={typeof title === 'string' ? title : undefined}>{children}</ListBody>
        {paging ? <ListPager {...paging} /> : footer}
      </section>
    </ListPageFrame>
  );
}

/** Whether a list page here fits the screen: false inside an object page's tab. */
const FitsScreen = createContext(true);

/** Whether a list laid out by hand here fits the screen (its column takes the height left). */
export function useListFitsScreen(): boolean {
  return useContext(FitsScreen);
}

/**
 * A list page's frame, for one laid out by hand (ListPage draws in one): skylcn-ui's
 * AppShellFill where the page fits the screen, a plain column inside an object page's tab
 * (ListPagesFlow). Put the title and the commands in it, then a ListBody and the pages.
 */
export function ListPageFrame({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return useContext(FitsScreen) ? (
    <AppShellFill className={className}>{children}</AppShellFill>
  ) : (
    <div className={cn('flex flex-col gap-4', className)}>{children}</div>
  );
}

/**
 * Around the open tab of an object page (a workspace with its band and menu): a list page
 * there flows with the page around it instead of fitting the screen; `flow={false}` (an object
 * page whose open page is one list) lets it fit. Always drawn, so the tree stays the same.
 */
export function ListPagesFlow({ flow = true, children }: { flow?: boolean; children: ReactNode }) {
  return <FitsScreen.Provider value={!flow}>{children}</FitsScreen.Provider>;
}

/**
 * Where a list scrolls inside a page that fits the screen (SkyForms' lists): from md it
 * takes the height left in its flex column and scrolls its rows, the DataList's header
 * held at its top; on phones the page scrolls. It keeps 12rem at least: on a short screen
 * (or zoomed in) the page runs on below and the content area scrolls, as before. ListPage
 * puts its list in one; a page laid out by hand puts its list in one inside ListPageFrame,
 * with the count or the pages after it. `label` names the scrolling region; while its rows
 * run past it (from md, never on a phone) it is reached and scrolled from the keyboard. The
 * rows a Tab reaches stop below the held header (scroll padding), not under it.
 */
export function ListBody({
  children,
  className,
  label,
}: {
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  const fits = useContext(FitsScreen);
  const [box, scrolls] = useScrolls(fits && Boolean(label));
  const region =
    fits && label ? { role: 'region', 'aria-label': label, tabIndex: scrolls ? 0 : undefined } : {};
  return (
    <div
      ref={box}
      data-slot="list-body"
      {...region}
      className={cn(
        'flex flex-col gap-3',
        fits &&
          'scrollbar focus-visible:ring-ring rounded-sm outline-hidden focus-visible:ring-2 md:min-h-48 md:flex-1 md:scroll-pt-10 md:overflow-y-auto',
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * Whether the box scrolls: its rows run past its height. Read again when the box or a row
 * changes size, and when rows come and go; a phone's box grows with its rows and never does.
 */
function useScrolls(watch: boolean) {
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const node = box.current;
    if (!watch || !node) return;
    const check = () => setScrolls(node.scrollHeight > node.clientHeight);
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver(check);
    const observe = () => {
      sizes.disconnect();
      sizes.observe(node);
      for (const child of Array.from(node.children)) sizes.observe(child);
      check();
    };
    const rows = new MutationObserver(observe);
    rows.observe(node, { childList: true });
    observe();
    return () => {
      sizes.disconnect();
      rows.disconnect();
    };
  }, [watch]);
  return [box, scrolls] as const;
}

export type SummaryItem = {
  key: string;
  label: string;
  value: ReactNode;
  /** A few words after the figure ("1 iptal", "5 görevli") or a TrendBadge; no charts. */
  hint?: ReactNode;
  /** Pressing the figure turns the list to its view; left out, the figure only says. */
  onSelect?: () => void;
  /** Pressing the figure opens the page it counts (Entra's clickable counts). */
  href?: string;
  /** The figure's view is the list's now. */
  active?: boolean;
};

const SUMMARY_ITEM = 'inline-flex max-w-full min-w-0 items-baseline gap-1 whitespace-nowrap';
const SUMMARY_PRESSABLE =
  'decoration-border-strong hover:text-foreground focus-visible:ring-ring rounded-sm underline underline-offset-4 outline-hidden transition-colors focus-visible:ring-2';

/**
 * A list's figures on one line, as SkyForms writes them by its lists ("42 form · 3 onay
 * bekliyor"): the name, the figure, a few words after it, `·` between them. A figure that
 * filters is a button that turns the list to its view (P6 A), the view shown marked; one
 * that counts a page is a link to it. Wraps on narrow screens; a line does not begin with `·`:
 * it stands in the gap before its figure, which at a line's start is outside the strip and cut.
 */
export function SummaryStrip({
  items,
  label = 'Özet',
  className,
}: {
  items: readonly SummaryItem[];
  label?: string;
  className?: string;
}) {
  if (!items.length) return null;
  return (
    <div
      role="group"
      aria-label={label}
      data-slot="summary-strip"
      className={cn(
        // The padding leaves a focus ring its room inside what is cut
        'text-subtle-foreground -mx-1 flex flex-wrap items-baseline gap-x-5 gap-y-1 overflow-x-clip px-1 text-xs',
        className,
      )}
    >
      {items.map((item, index) => {
        const body = (
          <>
            <span>{item.label}</span>
            <span className="text-foreground font-semibold tabular-nums">{item.value}</span>
            {item.hint ? <span className="min-w-0 truncate">{item.hint}</span> : null}
          </>
        );
        const look = cn(SUMMARY_ITEM, item.active && 'text-foreground decoration-skylab-400');
        return (
          <span key={item.key} className="relative inline-flex max-w-full min-w-0 items-baseline">
            {index > 0 ? (
              <span aria-hidden className="text-faint-foreground absolute top-0 -left-3">
                ·
              </span>
            ) : null}
            {item.href ? (
              <Link href={item.href} className={cn(look, SUMMARY_PRESSABLE)}>
                {body}
              </Link>
            ) : item.onSelect ? (
              <button
                type="button"
                aria-pressed={Boolean(item.active)}
                onClick={item.onSelect}
                className={cn(look, SUMMARY_PRESSABLE)}
              >
                {body}
              </button>
            ) : (
              <span className={look}>{body}</span>
            )}
          </span>
        );
      })}
    </div>
  );
}

/** A list's pages: how many rows there are, the page shown and the page size. */
export type ListPaging = {
  /** Every row the list holds (core's total for a list it pages). */
  total: number;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  /** Offers 25 / 50 / 100 under the list. */
  onPageSize?: (size: number) => void;
  /**
   * What `total` counts, when the list shows rows beside them: "1 çift kayıt" over the two
   * rows it is told apart by.
   */
  noun?: string;
};

/**
 * The paging bar (Entra's): "1–25 / 187", then the previous and next buttons and
 * the page numbers. Above a list (`top`) it sits at the end of the toolbar's row;
 * under it, it adds the page size. A list on one page shows only its count.
 */
export function ListPager({
  total,
  page,
  pageSize,
  onPage,
  onPageSize,
  noun,
  placement = 'bottom',
  className,
}: ListPaging & { placement?: 'top' | 'bottom'; className?: string }) {
  if (!total) return null;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), totalPages);
  const from = (current - 1) * pageSize + 1;
  const to = Math.min(current * pageSize, total);
  const sizes = onPageSize && total > PAGE_SIZES[0];
  return (
    <div
      data-slot="list-pager"
      data-placement={placement}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2',
        placement === 'bottom' ? 'justify-between' : 'ms-auto justify-end',
        className,
      )}
    >
      <p className="text-subtle-foreground text-xs whitespace-nowrap tabular-nums">
        {noun && totalPages === 1
          ? `${total} ${noun}`
          : [`${from}–${to} / ${total}`, noun].filter(Boolean).join(' ')}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {totalPages > 1 ? (
          <Pagination
            current={current}
            totalPages={totalPages}
            onPageChange={onPage}
            label={placement === 'top' ? 'Sayfalama, liste üstü' : 'Sayfalama'}
          />
        ) : null}
        {sizes && placement === 'bottom' ? (
          <label className={cn('text-subtle-foreground flex items-center gap-2', TEXT_SECONDARY)}>
            Sayfada
            <Select
              aria-label="Sayfadaki satır"
              size="sm"
              className="w-20"
              value={String(pageSize)}
              onChange={(change) => onPageSize(Number(change.target.value))}
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
      </div>
    </div>
  );
}

/** Under the list: how many rows, and the pages (50 a page by the standard). */
export function ListFooter({
  total,
  page,
  totalPages,
  pageSize,
  onPage,
  noun = 'kayıt',
}: {
  total: number;
  page: number;
  totalPages: number;
  /** Given, the count reads "1–50 / 120"; else "120 kayıt". */
  pageSize?: number;
  onPage: (page: number) => void;
  noun?: string;
}) {
  if (!total) return null;
  const count = pageSize
    ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} / ${total}`
    : `${total} ${noun}`;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-subtle-foreground text-xs tabular-nums">{count}</p>
      {totalPages > 1 ? (
        <Pagination current={page} totalPages={totalPages} onPageChange={onPage} />
      ) : null}
    </div>
  );
}

/** "Süzgeci temizle", under an empty list that a search or a view emptied (Carbon). */
export function ClearFiltersButton({ onClear }: { onClear: () => void }) {
  return (
    <Button className={BUTTON_TEXT} size="sm" variant="outline" onClick={onClear}>
      <X className="size-4" aria-hidden />
      Süzgeci temizle
    </Button>
  );
}

/**
 * Chosen rows of a list, by id, for the bulk bar. `resetKey` is the list's view (search,
 * view chip, page): when it changes the choice is dropped, so a bulk command never reaches
 * rows the reader no longer sees. Pass, for example, `${params.q}|${params.view}|${params.page}`.
 */
export function useRowSelection(resetKey = '') {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    if (selected.size) setSelected(new Set());
  }
  const toggle = useCallback((id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const toggleAll = useCallback((ids: readonly string[]) => {
    setSelected((current) =>
      ids.length > 0 && ids.every((id) => current.has(id))
        ? new Set([...current].filter((id) => !ids.includes(id)))
        : new Set([...current, ...ids]),
    );
  }, []);
  /** Leaves these out of the choice, chosen or not: rows that are gone. */
  const drop = useCallback((ids: readonly string[]) => {
    setSelected((current) => new Set([...current].filter((id) => !ids.includes(id))));
  }, []);
  const clear = useCallback(() => setSelected(new Set()), []);
  return useMemo(
    () => ({ selected, count: selected.size, toggle, toggleAll, drop, clear }),
    [selected, toggle, toggleAll, drop, clear],
  );
}

const CHECKBOX = 'accent-skylab-400 size-3.5 shrink-0';
/** 24px around the box: a near miss would open the row's link under it. */
const CHECKBOX_AREA = 'grid size-6 place-items-center';

/**
 * A DataList column of checkboxes: one per row and one in the header for the rows
 * on the page. Put it first in `columns`.
 */
export function selectionColumn<T>({
  selection,
  pageIds,
  idOf,
  nameOf,
}: {
  selection: ReturnType<typeof useRowSelection>;
  /** The ids of the rows on the page shown that can be chosen; the others have no box. */
  pageIds: readonly string[];
  idOf: (row: T) => string;
  /** Names each box for screen readers: "<name> seç". */
  nameOf: (row: T) => string;
}): DataListColumn<T> {
  const all = pageIds.length > 0 && pageIds.every((id) => selection.selected.has(id));
  const some = !all && pageIds.some((id) => selection.selected.has(id));
  return {
    id: 'select',
    width: '1.75rem',
    label: 'Seç',
    interactive: true,
    header: (
      <label className={CHECKBOX_AREA}>
        <input
          type="checkbox"
          className={CHECKBOX}
          aria-label="Sayfadakilerin hepsini seç"
          checked={all}
          // Some of the page chosen: neither ticked nor empty
          ref={(box) => {
            if (box) box.indeterminate = some;
          }}
          onChange={() => selection.toggleAll(pageIds)}
        />
      </label>
    ),
    cell: (row) =>
      pageIds.includes(idOf(row)) ? (
        <label className={CHECKBOX_AREA}>
          <input
            type="checkbox"
            className={CHECKBOX}
            aria-label={`${nameOf(row)} seç`}
            checked={selection.selected.has(idOf(row))}
            onChange={() => selection.toggle(idOf(row))}
          />
        </label>
      ) : null,
  };
}

/**
 * The command bar while rows are chosen: "3 seçili", the bulk commands (Command) and a
 * way to drop the choice. Put it in ListPage's `commands` in place of the CommandBar.
 */
export function SelectionBar({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <BulkBar count={count} onClear={onClear}>
      {children}
    </BulkBar>
  );
}

/**
 * A row's less used actions behind "⋯" (MenuItem / MenuLinkItem children), so a row
 * keeps at most one written action of its own. The button reads "<rowName>: eylemler".
 */
export function RowMenu({ rowName, children }: { rowName: string; children: ReactNode }) {
  const name = `${rowName}: eylemler`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconButton
            icon={MoreHorizontal}
            size="icon-sm"
            variant="ghost"
            label={name}
            // The row says the name: a long one in the tooltip is wider than a phone
            title="Eylemler"
          />
        }
      />
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}
