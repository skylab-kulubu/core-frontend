import { Notice } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useRef } from 'react';

/** A line about what changed under the reader; a new object says it again, the same words too. */
export type Flash = { text: string };

/** What changed under the reader, brought on screen: they may be far down the page. */
export function FlashNotice({ flash }: { flash: Flash }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView?.({ block: 'nearest' });
  }, [flash]);
  return (
    <div ref={box} className="scroll-my-20">
      <Notice tone="warning" title={flash.text} />
    </div>
  );
}
