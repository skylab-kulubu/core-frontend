'use client';

import {
  Card,
  DescriptionList,
  SideNav,
  SideNavLayout,
  cn,
  type DescriptionItem,
  type SideNavSection,
} from '@skylab-kulubu/skylcn-ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ListPagesFlow } from '@/components/chrome/ListPage';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { CoverBackdrop, CoverFrame } from './ObjectCover';

/**
 * The top band of an object page (an event, a group, an app, a person): the picture whole in
 * front of its own colours, the kind of thing and its owner, the name with the open page beside
 * it, state badges and a line of facts.
 */
export function ObjectPageHeader({
  eyebrow,
  title,
  section,
  badges,
  meta,
  cover,
  compact = false,
  line = false,
}: {
  /** The kind of thing and whose it is: "Etkinlik · GECEKODU". */
  eyebrow?: ReactNode;
  title: string;
  /** The open page's name, written after the title: "Yıldız Hackathon | Program". */
  section?: string;
  badges?: ReactNode;
  meta?: ReactNode;
  /** The picture and the initials that stand in for it; none: no picture place. */
  cover?: { src?: string; initials: string };
  /** On a phone, the picture small beside the name (an object's inner pages), not over it. */
  compact?: boolean;
  /**
   * One line, as the header of SkyForms' answers page: a small picture, the name, the open page
   * and the badges; the kind and the facts are left to the overview. For a page that is one list.
   */
  line?: boolean;
}) {
  if (line) {
    return (
      <div
        data-slot="object-page-header"
        data-line=""
        className="border-border-subtle bg-card relative overflow-hidden rounded-xl border"
      >
        {cover ? <CoverBackdrop src={cover.src} /> : null}
        <div className="relative flex min-w-0 items-center gap-3 px-3 py-2">
          {cover ? (
            <CoverFrame
              src={cover.src}
              initials={cover.initials}
              className="w-16 shrink-0 text-xs [&_img]:rounded-md"
            />
          ) : null}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
            <div className="flex min-w-0 items-baseline gap-x-1.5">
              <h1
                title={title}
                className="text-foreground-strong truncate text-base leading-tight font-semibold"
              >
                {title}
              </h1>
              {section ? (
                <span className="text-muted-foreground shrink-0 text-base leading-tight">
                  | {section}
                </span>
              ) : null}
            </div>
            {badges ? <div className="flex flex-wrap items-center gap-1.5">{badges}</div> : null}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      data-slot="object-page-header"
      className="border-border-subtle bg-card relative overflow-hidden rounded-xl border"
    >
      {cover ? <CoverBackdrop src={cover.src} /> : null}
      <div
        className={cn(
          'relative flex gap-3 p-3 sm:flex-row sm:items-center sm:gap-5 sm:p-4',
          compact ? 'flex-row items-center' : 'flex-col',
        )}
      >
        {cover ? (
          <CoverFrame
            src={cover.src}
            initials={cover.initials}
            // The initials shrink with a small frame (the picture's frame takes the class too)
            className={cn('shrink-0 sm:w-52', compact ? 'w-20 text-base sm:text-2xl' : 'w-full')}
          />
        ) : null}
        <div className="min-w-0 flex-1 space-y-1.5">
          {eyebrow ? (
            <p className={`text-muted-foreground font-medium ${TEXT_SECONDARY}`}>{eyebrow}</p>
          ) : null}
          <div className="flex flex-wrap items-baseline gap-x-1.5">
            <h1 className="text-foreground-strong text-xl leading-tight font-semibold sm:text-2xl">
              {title}
            </h1>
            {section ? (
              <span className="text-muted-foreground text-xl leading-tight sm:text-2xl">
                | {section}
              </span>
            ) : null}
          </div>
          {badges ? <div className="flex flex-wrap items-center gap-1.5">{badges}</div> : null}
          {meta ? (
            <div className={`text-secondary-foreground ${TEXT_SECONDARY}`}>{meta}</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * The menu row of an object page whose open page is one list: from md it takes the height left
 * and its open page fills it as a column, so the list scrolls inside (ListPage, ListBody). The
 * classes reach into skylcn-ui's SideNavLayout (the menu, its phone button, the open page) and
 * leave the menu its own height beside the list.
 */
const FIT_ROW = cn(
  'flex min-w-0 flex-col md:min-h-0 md:flex-1',
  '[&>div]:md:min-h-0 [&>div]:md:flex-1',
  '[&>div]:lg:grid-rows-[minmax(0,1fr)] [&>div]:lg:items-stretch [&>div>nav]:lg:self-start',
  '[&>div>div:last-child]:flex [&>div>div:last-child]:flex-col',
  '[&>div>div:last-child]:md:min-h-0 [&>div>div:last-child]:md:flex-1',
);

/**
 * An object page: its top band and command bar, notices under them, then the object's own menu
 * on the left (a button opening it on a phone) beside the open page. Without a menu, the page
 * alone at full width.
 *
 * `fit`: the open page is one list (Katılımcılar, Üyeler). As SkyForms' answers page, the page
 * fits the screen from md: the band (drawn as one line, ObjectPageHeader `line`), the commands
 * and the menu stay, and the list scrolls inside. Otherwise a list page here flows with the page.
 */
export function ObjectPage({
  header,
  commands,
  notices,
  menu,
  fit = false,
  children,
}: {
  header: ReactNode;
  commands?: ReactNode;
  notices?: ReactNode;
  menu?: {
    label: string;
    sections: readonly SideNavSection[];
    activeHref?: string;
    /** Extra classes on the wide-screen menu, such as an indent for an item's sub-items. */
    className?: string;
  };
  fit?: boolean;
  children: ReactNode;
}) {
  // One tree whether the page fits or not: moving between an object's pages must not build the
  // band, the commands and the menu again (the focus would fall to the body). Only classes, the
  // slot and the list pages' choice change. The fitting slot is skylcn-ui's AppShellFill's, so
  // the shell gives the page its height; its classes are AppShellFill's too.
  return (
    <div
      data-slot={fit ? 'app-shell-fill' : 'object-page'}
      className={fit ? 'flex flex-col gap-4 md:h-full md:min-h-0' : 'space-y-4'}
    >
      <header className="shrink-0 space-y-2">
        {header}
        {commands}
      </header>
      {notices}
      <div
        className={cn('min-w-0', fit && (menu ? FIT_ROW : 'flex flex-col md:min-h-0 md:flex-1'))}
      >
        {menu ? (
          <SideNavLayout
            nav={
              <SideNav
                aria-label={menu.label}
                sections={menu.sections}
                activeHref={menu.activeHref}
                className={menu.className}
              />
            }
          >
            <ListPagesFlow flow={!fit}>{children}</ListPagesFlow>
          </SideNavLayout>
        ) : (
          <ListPagesFlow flow={!fit}>{children}</ListPagesFlow>
        )}
      </div>
    </div>
  );
}

/** A framed block of an object's overview: its name, an optional way into its page, its content. */
export function ObjectCard({
  title,
  href,
  linkLabel = 'Aç',
  linkName,
  action,
  children,
  className,
}: {
  title: ReactNode;
  href?: string;
  linkLabel?: string;
  /** The link's name for screen readers when its label alone is not enough ("Açıklamayı düzenle"). */
  linkName?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn('flex min-w-0 flex-col gap-3 p-4', className)}>
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h2 className="text-foreground-strong text-sm font-semibold">{title}</h2>
        {action ??
          (href ? (
            <Link
              href={href}
              aria-label={linkName}
              className={`text-skylab-300 hover:text-foreground inline-flex items-center gap-1 ${TEXT_SECONDARY}`}
            >
              {linkLabel}
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          ) : null)}
      </div>
      {children}
    </Card>
  );
}

/** The object's key facts in two columns (the admin centre's "Essentials"), with a way to edit them. */
export function ObjectEssentials({
  items,
  editHref,
  title = 'Temel bilgiler',
  editName = 'Temel bilgileri düzenle',
  columns = 2,
}: {
  items: readonly DescriptionItem[];
  editHref?: string;
  title?: string;
  editName?: string;
  columns?: 1 | 2 | 3;
}) {
  return (
    <ObjectCard title={title} href={editHref} linkLabel="Düzenle" linkName={editName}>
      <DescriptionList items={items} columns={columns} />
    </ObjectCard>
  );
}
