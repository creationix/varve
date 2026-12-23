// Copies what the site shares with the rest of the repository into site/, the
// only folder that's served: the library, and the README's description of the
// format. Run it after changing either. --check only says whether it's needed.
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

const readme = read('README.md');
const start = readme.indexOf('\n## Part 1: ');
if (start < 0) throw new Error('README.md needs a "## Part 1: " heading');

const files: Record<string, string> = {
  'site/lib/varve.ts': read('varve.ts'),
  'site/format.md': `---
description: How Varve puts JSON on numbered lines, and how new versions are added and stored.
---

# The Varve format

<!-- Made from README.md by scripts/sync-site.ts: change it there. -->
${readme.slice(start)}`,
};

let stale = false;
for (const [path, content] of Object.entries(files)) {
  let current: string | undefined;
  try {
    current = read(path);
  } catch {}
  if (current === content) continue;
  if (process.argv.includes('--check')) {
    console.error(`${path} is out of date: run bun scripts/sync-site.ts`);
    stale = true;
  } else {
    writeFileSync(new URL(path, root), content);
    console.log(`wrote ${path}`);
  }
}
if (stale) process.exit(1);
