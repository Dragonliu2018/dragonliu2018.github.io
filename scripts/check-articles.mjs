#!/usr/bin/env node

import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const contentRoot = join(root, 'src/content/articles');
const checker = join(root, '.skills/dragon-blog-article/scripts/check-article.mjs');

function markdownFiles(directory) {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return markdownFiles(path);
      return entry.isFile() && entry.name.endsWith('.md') ? [path] : [];
    })
    .sort();
}

const files = markdownFiles(contentRoot);
if (files.length === 0) {
  console.error('ERROR: No Markdown articles found.');
  process.exit(1);
}

for (const file of files) {
  const result = spawnSync(
    process.execPath,
    ['--experimental-strip-types', checker, file],
    { cwd: root, stdio: 'inherit' },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}

console.log(`✓ Validated ${files.length} article(s).`);
