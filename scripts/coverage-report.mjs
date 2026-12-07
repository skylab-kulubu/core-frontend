// Jest's coverage as a short Markdown report: for a pull request, the coverage of the
// files it changes and how far it moved from main; for main, the whole suite's totals.
// No threshold: the report informs, it never fails a check (sector audit T5, 2026-12-07).
//
//   node scripts/coverage-report.mjs --current coverage/coverage-summary.json \
//     [--base base/coverage-summary.json] [--base-sha <sha>] [--changed changed.txt] [--full]
//   node scripts/coverage-report.mjs --list changed.txt   # the changed files Jest measures
//
// The summaries are Jest's json-summary reporter output. --changed lists the files the
// pull request touches, one per line (a pull request's report); --full says the whole
// suite ran, so the totals mean something. The report goes to stdout.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

export const MARKER = '<!-- jest-coverage -->';
const METRICS = [
  ['lines', 'satır'],
  ['statements', 'deyim'],
  ['branches', 'dal'],
  ['functions', 'fonksiyon'],
];

/** A summary keyed by repository path (src/...) instead of the runner's absolute path. */
export function normalize(summary) {
  const out = {};
  for (const [key, value] of Object.entries(summary ?? {})) {
    if (key === 'total') out.total = value;
    else {
      const at = key.lastIndexOf('/src/');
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
    .filter((file) => !/(^|\/)index\.(ts|tsx)$/.test(file))
    .filter((file) => !file.startsWith('src/test/'));
}

const pct = (metric) =>
  metric && metric.total > 0 ? `${metric.pct.toFixed(1)} %` : metric ? '–' : 'yok';

function delta(current, base) {
  if (!current || !base || current.total === 0 || base.total === 0) return '';
  const diff = current.pct - base.pct;
  if (Math.abs(diff) < 0.05) return '±0';
  return `${diff > 0 ? '+' : ''}${diff.toFixed(1)}`;
}

export function report({ current, base, baseSha, changed, full }) {
  const lines = [MARKER, '### Jest kapsamı (coverage)', ''];
  const shortSha = baseSha ? ` (\`${baseSha.slice(0, 7)}\`)` : '';
  const totals = (total, against) =>
    METRICS.map(([key, label]) => {
      const change = against ? ` (${delta(total[key], against[key]) || '–'})` : '';
      return `${label} ${pct(total[key])}${change}`;
    }).join(' · ');
  if (base?.total) lines.push(`main${shortSha}: ${totals(base.total)}`);
  else if (changed)
    lines.push('main: ölçüm yok (main’de kapsam özeti olan yeşil koşu bulunamadı).');
  if (full && current.total) {
    lines.push('', `${changed ? 'Bu dal' : 'Bütün takım'}: ${totals(current.total, base?.total)}`);
  }
  if (changed) {
    const files = sourceFiles(changed);
    lines.push('');
    if (files.length === 0) {
      lines.push('Değişen kaynak dosyası yok (yalnız test, yapılandırma ya da belge).');
    } else {
      lines.push(
        'Değişen dosyalar (satır; fark main’e göre):',
        '',
        '| Dosya | Satır | Fark | Dal |',
        '| --- | ---: | ---: | ---: |',
      );
      for (const file of files) {
        const now = current[file];
        const before = base?.[file];
        if (!now) {
          lines.push(`| \`${file}\` | ölçülmedi | | |`);
          continue;
        }
        const change = before ? delta(now.lines, before.lines) : 'yeni';
        lines.push(`| \`${file}\` | ${pct(now.lines)} | ${change} | ${pct(now.branches)} |`);
      }
    }
  }
  lines.push('', 'Eşik yok; bu rapor bilgi içindir, denetimi düşürmez.');
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n')}\n`;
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
      list: { type: 'string' },
      current: { type: 'string' },
      base: { type: 'string' },
      'base-sha': { type: 'string' },
      changed: { type: 'string' },
      full: { type: 'boolean', default: false },
    },
  });
  if (values.list) {
    const files = sourceFiles(readFileSync(values.list, 'utf8').split('\n'));
    process.stdout.write(files.map((file) => `${file}\n`).join(''));
    process.exit(0);
  }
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
      changed,
      full: values.full,
    }),
  );
}
