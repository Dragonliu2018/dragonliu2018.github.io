import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';

const contentRoot = resolve('src/content/articles');
const articlePath = resolve(process.argv[2]);
const source = readFileSync(articlePath, 'utf8');
const directories = new Set();
for (const match of source.matchAll(/!\[[^\]]*\]\((\.\/[^)\s]+)/g)) {
  const path = resolve(dirname(articlePath), decodeURIComponent(match[1]));
  const fromContent = relative(contentRoot, path);
  if (!fromContent.startsWith('..') && !isAbsolute(fromContent)) {
    directories.add(relative('.', dirname(path)));
  }
}
for (const directory of [...directories].sort()) console.log(directory);
