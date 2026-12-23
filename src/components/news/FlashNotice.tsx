import { Notice } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useRef } from 'react';

/** What changed under the reader, brought on screen: they may be far down the page. */
export function FlashNotice({ title }: { title: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView?.({ block: 'nearest' });
  }, [title]);
  return (
    <div ref={box} className="scroll-my-20">
      <Notice tone="warning" title={title} />
    </div>
  );
}
