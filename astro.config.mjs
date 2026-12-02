import { defineConfig } from 'astro/config';
import { existsSync, readFileSync } from 'fs';
import { join, extname } from 'path';
import { fileURLToPath } from 'url';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { rehypeArticleImages } from './scripts/rehype-article-images.mjs';
import { rehypePrivateImages } from './scripts/rehype-private-images.mjs';
import { remarkHeadingNumbers } from './scripts/remark-heading-numbers.mjs';
// Interview question metadata is parsed at Markdown build time; schema changes
// need the Astro config/plugin pipeline to reload in dev.
import { rehypeInterview } from './scripts/rehype-interview.mjs';
import { privateImagesDevPlugin, privateImagesIntegration } from './scripts/private-images.mjs';

const BASE = '';
const rawContentMode = process.env.CONTENT_MODE ?? 'public';
if (rawContentMode !== 'public' && rawContentMode !== 'private') {
  throw new Error(`Invalid CONTENT_MODE=${JSON.stringify(rawContentMode)}; expected "public" or "private".`);
}
const CONTENT_MODE = rawContentMode;
const PRIVATE_BUILD = CONTENT_MODE === 'private';
const PAGEFIND_OUTPUT = PRIVATE_BUILD ? 'dist-private' : 'dist';
const privateArticles = fileURLToPath(new URL('./src/data/private-articles.ts', import.meta.url));
const privateArticlesStub = fileURLToPath(new URL('./src/data/private-articles-stub.ts', import.meta.url));

const MIME = {
  '.js':   'application/javascript',
  '.json': 'application/json',
  '.css':  'text/css',
  '.wasm': 'application/wasm',
};
const PRIVATE_IMGS = fileURLToPath(new URL('./src/pages/articles/_private/imgs/', import.meta.url));
const PRIVATE_ARTICLES = fileURLToPath(new URL('./src/pages/articles/_private/articles/', import.meta.url));

export default defineConfig({
  site: 'https://dragonliu2018.github.io',
  base: '/',
  output: 'static',
  outDir: PRIVATE_BUILD ? './dist-private' : './dist',
  // ClientRouter otherwise attaches hover-prefetch listeners to every one of
  // the thousands of article/category links on aggregate pages.
  prefetch: { prefetchAll: false },

  markdown: {
    remarkPlugins: [remarkHeadingNumbers, remarkMath],
    rehypePlugins: [
      rehypeKatex,
      [rehypePrivateImages, {
        enabled: PRIVATE_BUILD,
        articleRoot: PRIVATE_ARTICLES,
        imageRoot: PRIVATE_IMGS,
        base: BASE,
      }],
      rehypeArticleImages,
      [rehypeInterview, { base: BASE }],
    ],
    shikiConfig: {
      theme: 'github-dark-dimmed',
      transformers: [{
        // 把代码围栏的 meta 字符串（如 title="xxx"）写入 data-meta 属性
        // 供客户端 enhanceCodeBlocks() 读取
        name: 'expose-meta',
        pre(node) {
          const raw = this.options?.meta?.__raw ?? '';
          if (raw) node.properties['data-meta'] = raw;
        },
      }],
    },
  },

  integrations: [
    privateImagesIntegration({ enabled: PRIVATE_BUILD, sourceDir: PRIVATE_IMGS }),
  ],

  vite: {
    define: {
      'process.env.CONTENT_MODE': JSON.stringify(CONTENT_MODE),
    },
    resolve: {
      alias: {
        '@private-articles': PRIVATE_BUILD ? privateArticles : privateArticlesStub,
      },
    },
    plugins: [
      privateImagesDevPlugin({ enabled: PRIVATE_BUILD, sourceDir: PRIVATE_IMGS }),
      {
        // Astro/Vite 本地路由按字面匹配 `+`，不把 `%2B` 当成同一段。
        // 侧边栏曾 encodeURIComponent 出 `%2B`，GitHub Pages 能解码，localhost 会 404。
        name: 'literal-plus-in-path',
        enforce: 'pre',
        configureServer(server) {
          server.middlewares.use((req, _res, next) => {
            const raw = req.url;
            if (!raw || !/%2B/i.test(raw)) return next();
            const q = raw.indexOf('?');
            const path = q === -1 ? raw : raw.slice(0, q);
            const query = q === -1 ? '' : raw.slice(q);
            req.url = path.replace(/%2B/gi, '+') + query;
            next();
          });
        },
      },
      {
        name: 'forbid-private-articles-in-public-build',
        enforce: 'pre',
        load(id) {
          if (PRIVATE_BUILD) return;
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/pages/articles/_private/')) {
            throw new Error(
              `Private article loaded during public build: ${id}. ` +
              'Public mode must not import Corvus sources.',
            );
          }
        },
      },
      {
        name: 'pagefind-dev-server',
        configureServer(server) {
          // 根路径站点的本地全文搜索索引。
          server.middlewares.use((req, res, next) => {
            const url = req.url ?? '';
            const prefix = '/pagefind/';
            const file = url.startsWith(prefix) ? url.slice(prefix.length) : null;
            if (!file) return next();

            const filePath = join(PAGEFIND_OUTPUT, 'pagefind', file.split('?')[0]);
            if (!existsSync(filePath)) return next();
            res.setHeader('Content-Type', MIME[extname(file)] ?? 'application/octet-stream');
            res.end(readFileSync(filePath));
          });
        },
      },
    ],
  },
});
