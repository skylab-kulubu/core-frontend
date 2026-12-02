'use client';

import { Button, Card, cn } from '@skylab-kulubu/skylcn-ui';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import {
  CheckInDone,
  CheckInForm,
  CheckInProblem,
  useCheckIn,
} from '@/components/workspace/CheckInForm';
import type { CheckInResult } from '@/lib/api/workspaces';
import { MY_WORK_HREF, formatCode, normalizeCheckInCode } from '@/lib/team-workspace';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * What a meeting's QR opens: the code it carries and one "Katıldım" for the signed-in person
 * (nothing is sent by opening the page). A code gone stale meanwhile leaves the field to type the
 * one on the screen.
 */
export default function CheckInPage() {
  const params = useSearchParams();
  const code = normalizeCheckInCode(params.get('code') ?? '');
  const check = useCheckIn();
  // A code typed after the QR's was refused: its answer replaces the QR's refusal
  const [typed, setTyped] = useState<CheckInResult | null>(null);
  const done = typed ?? (check.result && !check.error ? check.result : null);

  return (
    <div className="mx-auto flex w-full max-w-md min-w-0 flex-col gap-4">
      <PageHeader title="Yoklama" />
      <Card className="flex flex-col gap-4 p-4">
        {done ? (
          <CheckInDone result={done} />
        ) : code && !check.error ? (
          <>
            <p className="text-foreground-strong font-mono text-3xl tracking-[0.18em] tabular-nums">
              {formatCode(code)}
            </p>
            <Button
              variant="primary"
              className={BUTTON_TEXT}
              disabled={check.pending}
              onClick={() => void check.send({ code, via: 'qr' })}
            >
              Katıldım
            </Button>
          </>
        ) : (
          <>
            <CheckInProblem check={check} />
            <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Ekrandaki kodu yaz.</p>
            <CheckInForm autoFocus onDone={setTyped} />
          </>
        )}
        <Link href={MY_WORK_HREF} className={cn('text-skylab-300 hover:underline', TEXT_SECONDARY)}>
          İşlerim
        </Link>
      </Card>
    </div>
  );
}
