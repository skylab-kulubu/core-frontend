'use client';

import { Badge, cn, type BadgeTone } from '@skylab-kulubu/skylcn-ui';
import { statusChip, type StatusChipKind } from '@/lib/status-chip';

const TONE: Record<StatusChipKind, BadgeTone> = {
  active: 'success',
  passive: 'danger',
  pending: 'warning',
  'checked-in': 'success',
  guest: 'brand',
  member: 'strong',
  featured: 'brand',
  winner: 'success',
  neutral: 'neutral',
  draft: 'neutral',
  upcoming: 'brand',
  live: 'success',
  ended: 'strong',
  undated: 'neutral',
  cancelled: 'danger',
};

export function StatusChip({
  kind,
  label,
  className,
}: {
  kind: StatusChipKind;
  label?: string;
  className?: string;
}) {
  return (
    // 12px: skylcn-ui's badge writes 10px
    <Badge tone={TONE[kind]} className={cn('text-xs', className)}>
      {label ?? statusChip(kind).label}
    </Badge>
  );
}
