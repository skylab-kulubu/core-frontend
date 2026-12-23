'use client';

import { StateCard as Card } from '@skylab-kulubu/skylcn-ui';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** A loading, empty or error state; skylcn-ui's StateCard with the prop names the pages use. */
export function StateCard({
  title,
  description,
  Icon,
  isLoading,
  tone = 'neutral',
  level,
  children,
}: {
  title: string;
  /** The title's heading level: 1 when the card stands for a whole page, else 2. */
  level?: 1 | 2;
  description?: string;
  Icon?: LucideIcon;
  isLoading?: boolean;
  tone?: 'neutral' | 'danger' | 'warning' | 'brand';
  children?: ReactNode;
}) {
  return (
    <Card
      title={title}
      // skylcn-ui draws `h${level}`; its type starts at 2
      level={level as 2 | undefined}
      // 13px: skylcn-ui's state card writes its line at 12px
      description={description ? <span className={TEXT_SECONDARY}>{description}</span> : undefined}
      icon={Icon}
      loading={isLoading}
      tone={tone}
    >
      {children}
    </Card>
  );
}
