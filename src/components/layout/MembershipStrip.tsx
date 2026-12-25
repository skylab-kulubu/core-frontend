'use client';

import { Banner, Button } from '@skylab-kulubu/skylcn-ui';
import { IdCard } from 'lucide-react';
import { useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { lira, yearName } from '@/lib/club-membership';
import type { MembershipReminder } from '@/lib/own-membership';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * The strip over every page for a team member who has not paid this year's fee. It cannot be
 * closed: it goes once the payment is recorded (useMembershipReminder). The live region is there
 * from the start and empty, because a screen reader reads what is added to one, not always one
 * that arrives with its text.
 */
export function MembershipStrip({
  reminder,
  pathname,
}: {
  reminder: MembershipReminder | null;
  pathname: string;
}) {
  // The page the drawer was opened on: another page closes it
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  // "20 TL" stays in one piece
  const fee = reminder ? lira(reminder.feeKurus).replace(' ', '\u00a0') : '';
  return (
    <>
      <div aria-live="polite" aria-atomic="true">
        {reminder ? (
          <Banner
            // The region around it speaks; a role of its own would make it speak twice
            role={undefined}
            icon={IdCard}
            className={TEXT_SECONDARY}
            action={
              reminder.note ? (
                <Button
                  variant="outline"
                  size="sm"
                  className={`shrink-0 ${BUTTON_TEXT}`}
                  onClick={() => setOpenedOn(pathname)}
                >
                  Nasıl ödenir
                </Button>
              ) : null
            }
          >
            {/* A phone breaks the line between the two sentences, not inside one */}
            <p>
              <span className="inline-block">{reminder.label} üyeliğin yok.</span>{' '}
              <span className="inline-block">Yıllık ücret {fee}.</span>
            </p>
          </Banner>
        ) : null}
      </div>
      <Drawer
        open={Boolean(reminder?.note) && openedOn === pathname}
        onClose={() => setOpenedOn(null)}
        title="Nasıl ödenir"
      >
        {reminder ? (
          <>
            <p className="text-foreground text-sm">
              {yearName(reminder)} ücreti: {fee}
            </p>
            <p className="text-foreground text-sm wrap-anywhere whitespace-pre-line">
              {reminder.note}
            </p>
          </>
        ) : null}
      </Drawer>
    </>
  );
}
