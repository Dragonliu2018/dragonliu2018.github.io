import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';

const imagesRoot = resolve('public/images');
const source = readFileSync(process.argv[2], 'utf8');
const directories = new Set();
for (const match of source.matchAll(/!\[[^\]]*\]\((\/images\/[^)\s]+)/g)) {
  const path = resolve('public', decodeURIComponent(match[1]).slice(1));
  if (path.startsWith(`${imagesRoot}${sep}`)) directories.add(relative('.', dirname(path)));
}
for (const directory of [...directories].sort()) console.log(directory);
