'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { ExternalLink, File, Link2, StickyNote } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { learningApi, type Resource, type ResourceKind } from '@/lib/api/workspace-learning';
import { openInTab } from '@/lib/open-tab';
import { fileState, resourceHref, resourceProblemMessage } from '@/lib/team-resources';
import { validLink } from '@/lib/team-tasks';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useNotify } from '@/lib/ui/use-notify';

const ICONS: Record<ResourceKind, typeof File> = { link: Link2, file: File, note: StickyNote };
// relative: the hidden words after a cut title stay inside it, not past the screen
const OPENS = 'relative min-w-0 truncate text-left hover:underline';

/**
 * A resource by its title, which opens it: a link's address in a new tab, a clean file through
 * core's five-minute link (every open is in the access log), a note on its page. An address that
 * is not http(s) and a file that does not open (being scanned, refused,
 * removed) are only read.
 */
export function ResourceTitle({
  teamId,
  resource,
  onError,
  className,
}: {
  teamId: string;
  resource: Resource;
  onError: (message: string | null) => void;
  className?: string;
}) {
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const Icon = ICONS[resource.kind] ?? File;

  async function openFile() {
    if (busy) return;
    setBusy(true);
    onError(null);
    try {
      let expiresAt = '';
      const unopened = await openInTab(async () => {
        const link = await learningApi.resourceLink(teamId, resource.id);
        expiresAt = link.expiresAt;
        return link.url;
      });
      if (unopened) notify.unopenedTab('Dosyayı aç', unopened, expiresAt);
    } catch (cause) {
      onError(resourceProblemMessage(cause, 'Dosya açılamadı'));
    } finally {
      setBusy(false);
    }
  }

  const state = resource.kind === 'file' ? fileState(resource) : null;
  let title = <span className="min-w-0 truncate">{resource.title}</span>;
  if (resource.kind === 'note') {
    title = (
      <Link href={resourceHref(teamId, resource.id)} className={OPENS}>
        {resource.title}
      </Link>
    );
  } else if (resource.kind === 'link' && validLink(resource.url)) {
    title = (
      <a href={resource.url} target="_blank" rel="noreferrer noopener" className={OPENS}>
        {resource.title}
        <span className="sr-only"> (yeni sekme)</span>
        <ExternalLink aria-hidden className="text-subtle-foreground ml-1 inline size-3" />
      </a>
    );
  } else if (resource.kind === 'file' && !state) {
    title = (
      <button type="button" onClick={() => void openFile()} aria-busy={busy} className={OPENS}>
        {resource.title}
        <span className="sr-only"> (dosyayı aç)</span>
      </button>
    );
  }
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)}>
      <Icon aria-hidden className="text-muted-foreground size-4 shrink-0" />
      {title}
      {state ? (
        <span className={cn('text-muted-foreground shrink-0 font-normal', TEXT_SECONDARY)}>
          {state}
        </span>
      ) : null}
    </span>
  );
}
