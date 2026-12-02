'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { useMemo } from 'react';
import { encode } from 'uqr';

/**
 * A QR of `value` drawn in the page as SVG (uqr encodes; no image request, nothing for the
 * CSP to allow). The only place the panel encodes a QR itself: core draws the door and short
 * link QRs, but a meeting's code changes every 30 seconds and its QR carries the panel's own
 * address (core docs/team-workspace.md: "the panel draws the QR itself").
 */
export function CodeQr({
  value,
  label,
  className,
}: {
  value: string;
  /** What the QR is for, read out in place of the picture. */
  label: string;
  className?: string;
}) {
  const { size, path } = useMemo(() => {
    // Medium error correction: read from across a room, off a projector
    const qr = encode(value, { ecc: 'M', border: 2 });
    let d = '';
    qr.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { size: qr.size, path: d };
  }, [value]);

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className={cn('block bg-white', className)}
    >
      <path d={path} fill="#000" />
    </svg>
  );
}
