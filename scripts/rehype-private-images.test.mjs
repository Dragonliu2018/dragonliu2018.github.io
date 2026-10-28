import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

import {
  rehypePrivateImages,
  resolvePrivateImageReference,
} from './rehype-private-images.mjs';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'corvus-relative-images-'));
  const articleRoot = join(root, 'articles');
  const imageRoot = join(root, 'imgs');
  const sourcePath = join(articleRoot, 'Resume', '202610-AI.md');
  const imagePath = join(imageRoot, 'resume', '架构 图.svg');
  mkdirSync(join(articleRoot, 'Resume'), { recursive: true });
  mkdirSync(join(imageRoot, 'resume'), { recursive: true });
  writeFileSync(sourcePath, '# Resume\n');
  writeFileSync(imagePath, '<svg/>');
  return { root, articleRoot, imageRoot, sourcePath };
}

test('rewrites a Corvus repository-relative image to the deployed base URL', () => {
  const f = fixture();
  try {
    assert.equal(
      resolvePrivateImageReference({
        sourcePath: f.sourcePath,
        src: '../../imgs/resume/%E6%9E%B6%E6%9E%84%20%E5%9B%BE.svg?raw=1#diagram',
        articleRoot: f.articleRoot,
        imageRoot: f.imageRoot,
        base: '/vibe-reading/',
      }),
      '/vibe-reading/imgs/resume/%E6%9E%B6%E6%9E%84%20%E5%9B%BE.svg?raw=1#diagram',
    );
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('rehype transformer rewrites Markdown images and raw HTML', () => {
  const f = fixture();
  try {
    const tree = {
      type: 'root',
      children: [
        { type: 'element', tagName: 'img', properties: { src: '../../imgs/resume/架构 图.svg' }, children: [] },
        { type: 'raw', value: '<figure><img src="../../imgs/resume/架构 图.svg" width="900" /></figure>' },
        { type: 'element', tagName: 'p', properties: {}, children: [
          { type: 'element', tagName: 'img', properties: { src: 'https://example.com/a.png' }, children: [] },
        ] },
      ],
    };
    rehypePrivateImages({
      enabled: true,
      articleRoot: f.articleRoot,
      imageRoot: f.imageRoot,
      base: '/vibe-reading',
    })(tree, { path: f.sourcePath });

    assert.equal(tree.children[0].properties.src, '/vibe-reading/imgs/resume/%E6%9E%B6%E6%9E%84%20%E5%9B%BE.svg');
    assert.equal(tree.children[1].value, '<figure><img src="/vibe-reading/imgs/resume/%E6%9E%B6%E6%9E%84%20%E5%9B%BE.svg" width="900" /></figure>');
    assert.equal(tree.children[2].children[0].properties.src, 'https://example.com/a.png');
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('leaves public files and already-absolute image URLs unchanged', () => {
  const f = fixture();
  try {
    for (const src of [
      '/vibe-reading/imgs/resume/a.png',
      '/imgs/resume/a.png',
      'data:image/png;base64,AA==',
      'https://example.com/a.png',
    ]) {
      assert.equal(resolvePrivateImageReference({
        sourcePath: f.sourcePath,
        src,
        articleRoot: f.articleRoot,
        imageRoot: f.imageRoot,
      }), null);
    }

    assert.equal(resolvePrivateImageReference({
      sourcePath: join(f.root, 'public.md'),
      src: 'imgs/resume/架构 图.svg',
      articleRoot: f.articleRoot,
      imageRoot: f.imageRoot,
    }), null);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('fails fast when a Corvus image target does not exist', () => {
  const f = fixture();
  try {
    assert.throws(() => resolvePrivateImageReference({
      sourcePath: f.sourcePath,
      src: '../../imgs/resume/missing.png',
      articleRoot: f.articleRoot,
      imageRoot: f.imageRoot,
    }), /Corvus image not found/);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});
