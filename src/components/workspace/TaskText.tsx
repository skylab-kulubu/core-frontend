import { cn } from '@skylab-kulubu/skylcn-ui';
import type { ReactNode } from 'react';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

// `code`, **bold**, [text](https://…), a bare https://… address, *italic* or _italic_
const INLINE =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\((https?:\/\/[^\s)]+)\))|(https?:\/\/[^\s<>()]+)|(\*[^*\s][^*\n]*\*)|(_[^_\s][^_\n]*_)/g;

// Underlined always: in a sentence the colour alone does not tell a link (WCAG 1.4.1)
const LINK = 'text-skylab-300 break-all underline';

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  let n = 0;
  for (const match of text.matchAll(INLINE)) {
    const start = match.index ?? 0;
    if (start > at) out.push(text.slice(at, start));
    const [whole, code, bold, link, href, bare, star, under] = match;
    const k = `${key}-${n++}`;
    if (code) {
      out.push(
        <code key={k} className="bg-muted/60 rounded px-1 font-mono">
          {code.slice(1, -1)}
        </code>,
      );
    } else if (bold) out.push(<strong key={k}>{bold.slice(2, -2)}</strong>);
    else if (link && href) {
      out.push(
        <a key={k} href={href} target="_blank" rel="noreferrer noopener" className={LINK}>
          {link.slice(1, link.indexOf(']('))}
        </a>,
      );
    } else if (bare) {
      // A sentence's full stop or comma after an address is not part of it
      const trail = /[.,;:!?]+$/.exec(bare)?.[0] ?? '';
      const url = bare.slice(0, bare.length - trail.length);
      out.push(
        <a key={k} href={url} target="_blank" rel="noreferrer noopener" className={LINK}>
          {url}
        </a>,
      );
      if (trail) out.push(trail);
    } else if (star || under) out.push(<em key={k}>{whole.slice(1, -1)}</em>);
    at = start + whole.length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

function lines(block: string[], key: string): ReactNode[] {
  return block.flatMap((line, index) => [
    ...(index ? [<br key={`${key}-br-${index}`} />] : []),
    ...inline(line, `${key}-${index}`),
  ]);
}

// The line a block of code opens with: three backticks or more, maybe a language's name
const FENCE = /^(\s*)(`{3,})[^`]*$/;

type Part = { code: string } | { lines: string[] };

/** Blocks of code as they are written, and between them the paragraphs and the lists. */
function parts(text: string): Part[] {
  const out: Part[] = [];
  let block: string[] = [];
  const end = () => {
    if (block.length) out.push({ lines: block });
    block = [];
  };
  const all = text.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < all.length; i++) {
    const [, indent, fence] = FENCE.exec(all[i]) ?? [];
    if (fence) {
      end();
      const code: string[] = [];
      // Closed by as many backticks or more; one never closed runs to the end
      for (i++; i < all.length; i++) {
        const line = all[i].trim();
        if (line.length >= fence.length && /^`+$/.test(line)) break;
        code.push(all[i].startsWith(indent) ? all[i].slice(indent.length) : all[i]);
      }
      if (code.some((line) => line.trim() !== '')) out.push({ code: code.join('\n') });
    } else if (all[i].trim() === '') end();
    else block.push(all[i]);
  }
  end();
  return out;
}

/**
 * A task's description: the Markdown subset core keeps (paragraphs, lists, headings, bold,
 * italic, code, http(s) links), drawn as React text. No HTML is ever read from it.
 */
export function TaskText({ text, className }: { text: string; className?: string }) {
  const blocks = parts(text);
  if (!blocks.length) return null;
  return (
    <div
      className={cn(
        'text-secondary-foreground flex flex-col gap-2 break-words',
        TEXT_SECONDARY,
        className,
      )}
    >
      {blocks.map((part, index) => {
        const key = `b${index}`;
        if ('code' in part) {
          return (
            // Focusable, so that the keyboard can scroll a long line too; on paper it wraps
            <pre
              key={key}
              tabIndex={0}
              className="border-border-subtle bg-muted/40 focus-visible:ring-ring max-w-full overflow-x-auto rounded-md border px-3 py-2 font-mono text-xs/5 outline-hidden focus-visible:ring-2 print:overflow-visible print:break-words print:whitespace-pre-wrap"
            >
              <code>{part.code}</code>
            </pre>
          );
        }
        const block = part.lines;
        if (block.every((line) => /^\s*[-*]\s+/.test(line))) {
          return (
            <ul key={key} className="list-disc space-y-0.5 pl-5">
              {block.map((line, i) => (
                <li key={i}>{inline(line.replace(/^\s*[-*]\s+/, ''), `${key}-${i}`)}</li>
              ))}
            </ul>
          );
        }
        if (block.every((line) => /^\s*\d+[.)]\s+/.test(line))) {
          return (
            <ol key={key} className="list-decimal space-y-0.5 pl-5">
              {block.map((line, i) => (
                <li key={i}>{inline(line.replace(/^\s*\d+[.)]\s+/, ''), `${key}-${i}`)}</li>
              ))}
            </ol>
          );
        }
        const heading = /^#{1,6}\s+(.*)$/.exec(block[0]);
        if (heading && block.length === 1) {
          return (
            <p key={key} className="text-foreground font-semibold">
              {inline(heading[1], key)}
            </p>
          );
        }
        return <p key={key}>{lines(block, key)}</p>;
      })}
    </div>
  );
}
