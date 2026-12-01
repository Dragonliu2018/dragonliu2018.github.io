#!/usr/bin/env node
/**
 * add-image — 下载图片到本仓库 public/images，并只暂存这篇文章的图片。
 *
 * 用法：
 *   下载并暂存：  node scripts/add-image.mjs <slug> <url1> [url2 ...]
 *   仅暂存已手动下载的图：node scripts/add-image.mjs <slug> --commit-only
 *
 * 示例：
 *   node scripts/add-image.mjs doris-official-compaction https://a.com/fig1.png https://b.com/fig2.png
 *   # （知乎/公众号等反爬站点需 agent-browser 手动下到 public/images/articles/<slug>/ 后）
 *   node scripts/add-image.mjs doris-official-compaction --commit-only
 *
 * 图片落地路径：public/images/articles/<slug>/（与文章引用 /images/articles/<slug>/ 一致）
 * 文件名取 URL 末段；无扩展名默认 .png；同名自动加序号。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, extname, basename, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const IMAGES_ARTICLES = join(ROOT, 'public/images/articles');

const [, , slug, ...rest] = process.argv;
const commitOnly = rest.includes('--commit-only');
const urls = rest.filter(a => !a.startsWith('--'));

if (!slug || (!commitOnly && urls.length === 0)) {
  console.error('用法: node scripts/add-image.mjs <slug> <url1> [url2 ...]');
  console.error('     node scripts/add-image.mjs <slug> --commit-only');
  process.exit(1);
}

const slugDir = resolve(IMAGES_ARTICLES, slug);
const relativeDir = relative(IMAGES_ARTICLES, slugDir);
if (!relativeDir || relativeDir.startsWith('..') || isAbsolute(relativeDir)) {
  throw new Error('slug must identify a directory inside public/images/articles');
}

function fileNameFromUrl(url, idx) {
  let name = '';
  try { name = basename(new URL(url).pathname); } catch { name = ''; }
  if (!extname(name)) name = `image-${idx + 1}.png`;
  return name;
}

async function download(url, dest) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`下载失败 ${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(dest, buf);
  console.log(`  ✓ ${dest.replace(ROOT, '')}`);
}

// 1. 下载（--commit-only 跳过）
if (!commitOnly) {
  await mkdir(slugDir, { recursive: true });
  console.log(`下载 ${urls.length} 张图 → public/images/articles/${slug}/`);
  for (let i = 0; i < urls.length; i++) {
    let name = fileNameFromUrl(urls[i], i);
    let dest = join(slugDir, name);
    if (existsSync(dest)) {
      const ext = extname(name);
      const base = ext ? name.slice(0, -ext.length) : name;
      dest = join(slugDir, `${base}-${i}${ext}`);
    }
    try { await download(urls[i], dest); }
    catch (e) { console.error(`  ✗ ${e.message}`); }
  }
} else {
  console.log(`--commit-only：跳过下载，暂存 public/images/articles/${slug}/ 已有图`);
}

// Stage only this article's images; commits and pushes belong to the caller.
if (!existsSync(slugDir)) throw new Error(`图片目录不存在: ${slugDir}`);
execFileSync('git', ['add', '--', relative(ROOT, slugDir)], { cwd: ROOT, stdio: 'inherit' });
console.log('✓ 图片已暂存，请与文章一起提交到当前博客仓库。');
