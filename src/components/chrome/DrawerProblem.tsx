import { useEffect, useRef } from 'react';

/** Why a drawer was not saved, brought on screen: a phone's drawer is longer than the screen. */
export function DrawerProblem({ id, children }: { id?: string; children: string }) {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    line.current?.scrollIntoView?.({ block: 'nearest' });
  }, [children]);
  return (
    <p ref={line} id={id} role="alert" className="text-destructive scroll-my-4 text-sm">
      {children}
    </p>
  );
}
