// Jest's coverage as a short Markdown report. No threshold: the report informs, it never
// fails a check (sector audit T5, 2026-12-07). Both summaries come from the whole suite
// (a pull request runs it too), so the numbers compare like with like.
//
//   node scripts/coverage-report.mjs --current coverage/coverage-summary.json \
//     [--base main/coverage-summary.json] [--base-sha <sha>] [--head-sha <sha>] \
//     [--changed changed.txt]
//
// --current and --base are Jest's json-summary output, main's from its last green run.
// --changed lists the files a pull request touches, one per line: then the report also
// gives those files and every other file whose coverage moved. The report goes to stdout.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

export const MARKER = '<!-- jest-coverage -->';
const METRICS = [
  ['lines', 'satır'],
  ['statements', 'deyim'],
  ['branches', 'dal'],
  ['functions', 'fonksiyon'],
];
/** At most this many "moved" rows, the largest moves first. */
const MOVED_ROWS = 20;

/** A summary keyed by repository path (src/...) instead of the runner's absolute path. */
export function normalize(summary, root = process.cwd()) {
  const out = {};
  const prefix = `${root.replace(/\/$/, '')}/`;
  for (const [key, value] of Object.entries(summary ?? {})) {
    if (key === 'total') out.total = value;
    else if (key.startsWith(prefix)) out[key.slice(prefix.length)] = value;
    else {
      // Another checkout (main's run): its root ends where the first src/ starts
      const at = key.indexOf('/src/');
      out[at >= 0 ? key.slice(at + 1) : key] = value;
    }
  }
  return out;
}

/** Source files Jest measures (jest.config.cjs collectCoverageFrom), from a changed-file list. */
export function sourceFiles(changed) {
  return changed
    .map((line) => line.trim())
    .filter((file) => /^src\/.*\.(ts|tsx)$/.test(file))
    .filter((file) => !/\.(test|spec)\.(ts|tsx)$/.test(file) && !file.endsWith('.d.ts'))
    .filter((file) => !/(^|\/)index\.(ts|tsx)$/.test(file));
}

const pct = (metric) => (metric && metric.total > 0 ? `${metric.pct.toFixed(1)} %` : '–');

function diff(current, base) {
  if (!current || !base || current.total === 0 || base.total === 0) return null;
  return current.pct - base.pct;
}

function shown(change) {
  if (change === null) return '–';
  if (Math.abs(change) < 0.05) return '±0';
  return `${change > 0 ? '+' : ''}${change.toFixed(1)}`;
}

function table(rows) {
  return [
    '| Dosya | Satır | Fark | Dal |',
    '| --- | ---: | ---: | ---: |',
    ...rows.map((row) => `| \`${row.file}\` | ${row.lines} | ${row.change} | ${row.branches} |`),
  ];
}

export function report({ current, base, baseSha, headSha, changed }) {
  const lines = [MARKER, '### Jest kapsamı (coverage)', ''];
  const short = (sha) => (sha ? ` (\`${sha.slice(0, 7)}\`)` : '');
  const totals = (total, against) =>
    METRICS.map(([key, label]) => {
      const change = against ? ` (${shown(diff(total[key], against[key]))})` : '';
      return `${label} ${pct(total[key])}${change}`;
    }).join(' · ');

  if (!changed) {
    lines.push(`Bütün takım${short(headSha)}: ${totals(current.total ?? {})}`);
  } else {
    lines.push(
      base?.total
        ? `main${short(baseSha)}: ${totals(base.total)}`
        : 'main: ölçüm yok (main’de kapsam özeti olan yeşil koşu bulunamadı).',
      '',
      `Bu PR${short(headSha)}: ${totals(current.total ?? {}, base?.total)}`,
    );

    const files = sourceFiles(changed);
    if (files.length) {
      lines.push('', 'Değiştirdiği dosyalar (satır; fark main’e göre):', '');
      lines.push(
        ...table(
          files.map((file) => {
            const now = current[file];
            const before = base?.[file];
            return {
              file,
              lines: now ? pct(now.lines) : 'ölçülmedi',
              change:
                now && base?.total && !before ? 'yeni' : shown(diff(now?.lines, before?.lines)),
              branches: now ? pct(now.branches) : '',
            };
          }),
        ),
      );
    }

    if (base?.total) {
      const moved = Object.keys(current)
        .filter((file) => file !== 'total' && !files.includes(file) && base[file])
        .map((file) => ({ file, change: diff(current[file].lines, base[file].lines) }))
        .filter(({ change }) => change !== null && Math.abs(change) >= 0.05)
        .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
      if (moved.length) {
        lines.push('', 'Kapsamı değişen öteki dosyalar:', '');
        lines.push(
          ...table(
            moved.slice(0, MOVED_ROWS).map(({ file, change }) => ({
              file,
              lines: pct(current[file].lines),
              change: shown(change),
              branches: pct(current[file].branches),
            })),
          ),
        );
        if (moved.length > MOVED_ROWS)
          lines.push('', `… ve ${moved.length - MOVED_ROWS} dosya daha.`);
      }
    }
  }
  lines.push('', 'Eşik yok; bu rapor bilgi içindir, denetimi düşürmez.');
  return `${lines.join('\n')}\n`;
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      current: { type: 'string' },
      base: { type: 'string' },
      'base-sha': { type: 'string' },
      'head-sha': { type: 'string' },
      changed: { type: 'string' },
    },
  });
  const current = normalize(readJson(values.current) ?? {});
  const base = values.base ? normalize(readJson(values.base)) : null;
  const changed = values.changed
    ? readFileSync(values.changed, 'utf8').split('\n').filter(Boolean)
    : null;
  process.stdout.write(
    report({
      current,
      base: base?.total ? base : null,
      baseSha: values['base-sha'],
      headSha: values['head-sha'],
      changed,
    }),
  );
}
