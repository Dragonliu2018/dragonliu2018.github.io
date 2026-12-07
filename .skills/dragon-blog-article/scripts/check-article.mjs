#!/usr/bin/env node

import { readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from 'astro/markdown';
import { parseArticleFrontmatter } from '../../../src/data/article-schema.ts';
import { categoryDirectory } from '../../../src/data/paths.ts';

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const contentRoot = resolve(repositoryRoot, 'src/content/articles');
const input = process.argv[2];

if (!input) {
  console.error('ERROR: Usage: check-article.mjs <article.md>');
  process.exit(1);
}

const articlePath = resolve(process.cwd(), input);
const errors = [];
const warnings = [];

function error(message) {
  errors.push(message);
}

function warning(message) {
  warnings.push(message);
}

try {
  if (!statSync(articlePath).isFile()) error(`Not a file: ${articlePath}`);
} catch {
  error(`File does not exist: ${articlePath}`);
}

const relativePath = relative(contentRoot, articlePath);
if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
  error('Article must be inside src/content/articles/.');
}
if (extname(articlePath) !== '.md') error('Only Markdown articles are supported.');
if (!/^[a-z0-9-]+\.md$/.test(basename(articlePath))) {
  error(`Filename must be lowercase kebab-case: ${basename(articlePath)}`);
}

let source = '';
let frontmatter;
if (errors.length === 0) {
  try {
    source = readFileSync(articlePath, 'utf8');
    const parsed = parseFrontmatter(source);
    frontmatter = parseArticleFrontmatter(parsed.frontmatter, relativePath);
  } catch (cause) {
    error(cause instanceof Error ? cause.message : String(cause));
  }
}

const expectedDirectory = frontmatter ? categoryDirectory(frontmatter.category) : '';
if (frontmatter) {
  const actualDirectory = dirname(relativePath);
  if (actualDirectory !== expectedDirectory && !actualDirectory.startsWith(`${expectedDirectory}/`)) {
    error(`Article directory must start with category: src/content/articles/${expectedDirectory}/`);
  }

  const requiredForPublication = [
    ['category', frontmatter.category.length > 0],
    ['tags', frontmatter.tags.length > 0],
    ['description', frontmatter.description.trim().length > 0],
    ['contentType', Boolean(frontmatter.contentType)],
    ['readingTime', Boolean(frontmatter.readingTime)],
    ['aiModel', Boolean(frontmatter.aiModel)],
  ];
  for (const [field, present] of requiredForPublication) {
    if (!present) error(`Frontmatter field is required for generated articles: ${field}`);
  }

  const articleSlug = basename(articlePath, '.md');
  const articleSource = frontmatter.source;
  if (articleSource?.type === 'PR' || articleSource?.type === 'commit') {
    if (!articleSource.id) error(`${articleSource.type} source requires id.`);
    if (!articleSource.prType) error(`${articleSource.type} source requires prType.`);
    if (articleSource.id) {
      const prefix = `${articleSource.project}-${articleSource.type}-${articleSource.id}-`
        .toLowerCase();
      if (!articleSlug.startsWith(prefix)) {
        error(`Filename must start with ${prefix} for this source.`);
      }
    }
  }
  if (articleSource?.type === '论文解读' && !articleSource.url) {
    error('Paper article source requires a canonical online url.');
  }
  if (articleSource?.type === 'article') {
    if (!articleSource.url) error('Repost/translation source requires a canonical url.');
    if (!['repost', 'translation'].includes(frontmatter.origin)) {
      error('source.type "article" requires origin "repost" or "translation".');
    }
  }
}

if (source) {
  const body = source.replace(/^---\s*\n[\s\S]*?\n---\s*\n/, '');
  let inFence = false;
  for (const line of body.split('\n')) {
    const fence = line.match(/^```(.*)$/);
    if (fence) {
      if (!inFence && fence[1].trim().length === 0) {
        error('Every fenced code block must specify a language (use text for diagrams).');
      }
      inFence = !inFence;
      continue;
    }
    if (!inFence && /^#\s+/.test(line)) {
      error('Article body must start headings at ##; H1 comes from the layout.');
    }
  }

  const imagePattern = /!\[[^\]]*\]\(([^)\s]+)(?:\s+['"][^'"]*['"])?\)/g;
  const articleSlug = basename(articlePath, '.md');
  const expectedImagePrefix = `./${articleSlug}/`;
  const expectedAssetRoot = resolve(dirname(articlePath), articleSlug);
  for (const match of body.matchAll(imagePattern)) {
    const url = match[1];
    if (/^https?:\/\//i.test(url)) {
      error(`Remote image must be localized: ${url}`);
      continue;
    }
    let decodedUrl;
    try { decodedUrl = decodeURIComponent(url); }
    catch { error(`Invalid image URL encoding: ${url}`); continue; }
    if (!decodedUrl.startsWith(expectedImagePrefix)) {
      error(`Article image must use ${expectedImagePrefix}...: ${url}`);
      continue;
    }
    const assetPath = resolve(dirname(articlePath), decodedUrl);
    const assetRelative = relative(expectedAssetRoot, assetPath);
    if (assetRelative.startsWith('..') || isAbsolute(assetRelative)) {
      error(`Article image must stay inside ${expectedImagePrefix}: ${url}`);
      continue;
    }
    try {
      if (!statSync(assetPath).isFile()) error(`Referenced image is not a file: ${url}`);
    } catch {
      error(`Referenced image does not exist: ${url}`);
    }
  }

  if (frontmatter?.source && ['PR', 'commit', 'article', '论文解读'].includes(frontmatter.source.type)
      && !/^##\s+相关阅读\s*$/m.test(body)) {
    warning('No “## 相关阅读” section; add one only if real related articles exist.');
  }
}

if (errors.length > 0) {
  console.error(`✗ Article check failed: ${relativePath}`);
  for (const message of errors) console.error(`  · ${message}`);
  for (const message of warnings) console.error(`  ⚠ ${message}`);
  process.exit(1);
}

console.log(`✓ Article check passed: ${relativePath}`);
for (const message of warnings) console.log(`  ⚠ ${message}`);
