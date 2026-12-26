// One coverage summary (Jest's json-summary) from the parts that ran apart (jest --shard).
//
//   node scripts/coverage-merge.mjs <coverage-final.json>… > coverage-summary.json
//
// A summary cannot be added up: two parts that cover the same line would count it twice. So each part
// leaves its counts per statement (the json reporter), and they are added here.
import coverage from 'istanbul-lib-coverage';
import { readFileSync } from 'node:fs';

const map = coverage.createCoverageMap({});
for (const part of process.argv.slice(2)) map.merge(JSON.parse(readFileSync(part, 'utf8')));

const summary = { total: map.getCoverageSummary().toJSON() };
for (const file of map.files()) summary[file] = map.fileCoverageFor(file).toSummary().toJSON();
process.stdout.write(JSON.stringify(summary));
