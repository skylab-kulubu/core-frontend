// Jest's coverage as a short Markdown report. No threshold: the report informs, it never
// fails a check (sector audit T5, 2026-12-07).
//
//   node scripts/coverage-report.mjs --current coverage/coverage-summary.json \
//     [--base main/coverage-summary.json] [--base-sha <sha>] [--head-sha <sha>] \
//     [--changed changed.txt] [--full]
//
// --current and --base are Jest's json-summary output, main's from its last green run (the
// whole suite). --changed lists the files a pull request touches, one per line. A pull
// request runs only the tests its changes reach (--changedSince), so:
//   - a source file it changes is measured by every test that loads it, as on main: its
//     number and its change against main are comparable;
//   - any other file those tests reach is measured by them alone: its number says what
//     they cover, not the file's coverage; it is listed beside main's, with no change;
//   - totals only with --full (the whole suite ran, e.g. after a dependency change).
// The report goes to stdout.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

export const MARKER = '<!-- jest-coverage -->';
const METRICS = [
  ['lines', 'satır'],
  ['statements', 'deyim'],
  ['branches', 'dal'],
  ['functions', 'fonksiyon'],
];
/** At most this many rows of files the pull request does not change. */
const ROWS = 20;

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
  return (
    changed
      .map((line) => line.trim())
      .filter((file) => /^src\/.*\.(ts|tsx)$/.test(file))
      .filter((file) => !/\.(test|spec)\.(ts|tsx)$/.test(file) && !file.endsWith('.d.ts'))
      .filter((file) => !/(^|\/)index\.(ts|tsx)$/.test(file))
      // The tests' own helpers and fixtures
      .filter((file) => !file.startsWith('src/test/'))
  );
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

export function report({ current, base, baseSha, headSha, changed, full }) {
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
      full
        ? `Bu PR${short(headSha)}, bütün takım: ${totals(current.total ?? {}, base?.total)}`
        : `Bu PR${short(headSha)}: yalnız değişikliklerin ulaştığı testler koştu, toplam yok.`,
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
              lines: now ? pct(now.lines) : 'hiçbir test yüklemiyor',
              change:
                now && base?.total && !before ? 'yeni' : shown(diff(now?.lines, before?.lines)),
              branches: now ? pct(now.branches) : '',
            };
          }),
        ),
      );
    }

    const others = Object.keys(current)
      .filter((file) => file !== 'total' && !files.includes(file) && current[file].lines.total > 0)
      .filter((file) => !file.startsWith('src/test/'));
    if (full && base?.total) {
      const moved = others
        .filter((file) => base[file])
        .map((file) => ({ file, change: diff(current[file].lines, base[file].lines) }))
        .filter(({ change }) => change !== null && Math.abs(change) >= 0.05)
        .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
      if (moved.length) {
        lines.push('', 'Kapsamı değişen öteki dosyalar:', '');
        lines.push(
          ...table(
            moved.slice(0, ROWS).map(({ file, change }) => ({
              file,
              lines: pct(current[file].lines),
              change: shown(change),
              branches: pct(current[file].branches),
            })),
          ),
        );
        if (moved.length > ROWS) lines.push('', `… ve ${moved.length - ROWS} dosya daha.`);
      }
    } else if (!full && others.length) {
      const reached = others.sort((a, b) => current[b].lines.covered - current[a].lines.covered);
      lines.push(
        '',
        'Değişen testlerin yüklediği öteki dosyalar (yalnız bu testlerle; main bütün takımla):',
        '',
        '| Dosya | Bu testlerle | main |',
        '| --- | ---: | ---: |',
        ...reached
          .slice(0, ROWS)
          .map(
            (file) => `| \`${file}\` | ${pct(current[file].lines)} | ${pct(base?.[file]?.lines)} |`,
          ),
      );
      if (reached.length > ROWS) lines.push('', `… ve ${reached.length - ROWS} dosya daha.`);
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
      full: { type: 'boolean', default: false },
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
      full: values.full,
    }),
  );
}
