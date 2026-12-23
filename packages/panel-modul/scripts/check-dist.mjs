// The built files must hold no copy of anything the panel shares with a module: they may import
// only React and the package itself, and the next/* stand-ins, which a module bundles, may reach
// the package only by its name (a path would bundle a second copy of its context). Runs after build.
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const { name, exports, peerDependencies, dependencies } = JSON.parse(
  readFileSync('package.json', 'utf8'),
);
const problems = [];

if (dependencies) problems.push('package.json has dependencies; the package brings none');
if (!peerDependencies?.react) problems.push('react is not a peer dependency');

for (const [entry, target] of Object.entries(exports)) {
  for (const file of typeof target === 'string' ? [target] : Object.values(target)) {
    if (!existsSync(file)) problems.push(`${entry}: ${file} was not built`);
  }
}

const files = readdirSync('dist', { recursive: true }).filter((file) => file.endsWith('.js'));
for (const file of files) {
  const source = readFileSync(`dist/${file}`, 'utf8');
  const imports = [...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g)];
  for (const [, from] of imports) {
    const shim = file.startsWith('next-shim');
    const allowed =
      from === 'react' ||
      from === 'react/jsx-runtime' ||
      (shim ? from === name : /^\.\//.test(from));
    if (!allowed) problems.push(`dist/${file} imports ${from}`);
  }
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`dist: ${files.length} files, only react is imported`);
