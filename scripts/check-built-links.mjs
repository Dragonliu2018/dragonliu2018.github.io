#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';

const site = new URL('https://dragonliu2018.github.io/');

function* htmlFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* htmlFiles(path);
    else if (entry.isFile() && entry.name.endsWith('.html')) yield path;
  }
}

function* references(node) {
  const attributes = new Map(node.attrs?.map(({ name, value }) => [name, value]));
  const tag = node.tagName;
  if (tag === 'a' || tag === 'link') {
    if (attributes.has('href')) yield { tag, attribute: 'href', value: attributes.get('href') };
  }
  if (['img', 'source', 'script', 'video', 'audio'].includes(tag)) {
    if (attributes.has('src')) yield { tag, attribute: 'src', value: attributes.get('src') };
  }
  if (tag === 'video' && attributes.has('poster')) {
    yield { tag, attribute: 'poster', value: attributes.get('poster') };
  }
  if (tag === 'img' || tag === 'source') {
    for (const candidate of (attributes.get('srcset') ?? '').split(',')) {
      const value = candidate.trim().split(/\s+/)[0];
      if (value) yield { tag, attribute: 'srcset', value };
    }
  }
  for (const child of node.childNodes ?? []) yield* references(child);
}

export function checkBuiltLinks(outputDirectory) {
  const output = resolve(outputDirectory);
  const errors = [];
  let checked = 0;
  let pages = 0;

  for (const htmlFile of htmlFiles(output)) {
    pages++;
    const page = relative(output, htmlFile).split(sep).join('/');
    const pageUrl = new URL(page, site);
    const document = parse(readFileSync(htmlFile, 'utf8'));

    for (const { tag, attribute, value } of references(document)) {
      if (!value) continue;
      let target;
      try {
        target = new URL(value, pageUrl);
      } catch {
        errors.push(`${page}: invalid ${tag} ${attribute}="${value}"`);
        continue;
      }
      if (target.origin !== site.origin) continue;
      checked++;

      let pathname;
      try {
        pathname = decodeURIComponent(target.pathname);
      } catch {
        errors.push(`${page}: invalid URL encoding in ${tag} ${attribute}="${value}"`);
        continue;
      }
      const file = resolve(output, `.${pathname}`);
      if (file !== output && !file.startsWith(`${output}${sep}`)) {
        errors.push(`${page}: path escapes output in ${tag} ${attribute}="${value}"`);
        continue;
      }
      const candidates = [file, join(file, 'index.html')];
      if (!candidates.some((candidate) => existsSync(candidate) && statSync(candidate).isFile())) {
        errors.push(`${page}: missing ${tag} ${attribute}="${value}"`);
      }
    }
  }
  return { pages, checked, errors };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = resolve(import.meta.dirname, '../dist');
  if (!existsSync(output)) {
    console.error('Build output is missing. Run npm run build first.');
    process.exit(1);
  }
  const { pages, checked, errors } = checkBuiltLinks(output);
  if (errors.length) {
    console.error(errors.join('\n'));
    console.error(`✗ ${errors.length} broken local reference(s) in ${pages} page(s).`);
    process.exit(1);
  }
  console.log(`✓ Checked ${checked} local references in ${pages} page(s).`);
}
