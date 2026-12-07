import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkBuiltLinks } from './check-built-links.mjs';

test('resolves encoded article routes, images, query strings, and srcset variants', () => {
  const output = mkdtempSync(join(tmpdir(), 'blog-links-'));
  try {
    mkdirSync(join(output, 'articles/AI/Image Model'), { recursive: true });
    mkdirSync(join(output, '_astro'), { recursive: true });
    writeFileSync(join(output, 'index.html'), `
      <a href="/">Home</a>
      <a href="/articles/AI/Image%20Model/?view=full#intro">Article</a>
      <img src="/_astro/small.webp" srcset="/_astro/small.webp 640w, /_astro/large.webp 1280w">
      <a href="https://example.com/elsewhere">External</a>
    `);
    writeFileSync(join(output, 'articles/AI/Image Model/index.html'), '<h1 id="intro">Article</h1>');
    writeFileSync(join(output, '_astro/small.webp'), 'small');
    writeFileSync(join(output, '_astro/large.webp'), 'large');

    const result = checkBuiltLinks(output);
    assert.equal(result.pages, 2);
    assert.equal(result.checked, 5);
    assert.deepEqual(result.errors, []);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});

test('reports broken article and responsive image references', () => {
  const output = mkdtempSync(join(tmpdir(), 'blog-links-'));
  try {
    writeFileSync(join(output, 'index.html'), `
      <a href="/articles/missing/">Article</a>
      <img srcset="/_astro/missing.webp 640w">
    `);
    const result = checkBuiltLinks(output);
    assert.equal(result.errors.length, 2);
    assert.match(result.errors[0], /articles\/missing/);
    assert.match(result.errors[1], /_astro\/missing.webp/);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});
