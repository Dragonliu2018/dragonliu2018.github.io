import { defineConfig } from 'astro/config';
import { existsSync, readFileSync } from 'fs';
import { join, extname } from 'path';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { rehypeArticleImages } from './scripts/rehype-article-images.mjs';
import { remarkHeadingNumbers } from './scripts/remark-heading-numbers.mjs';
// Interview question metadata is parsed at Markdown build time; schema changes
// need the Astro config/plugin pipeline to reload in dev.
import { rehypeInterview } from './scripts/rehype-interview.mjs';

const PAGEFIND_OUTPUT = 'dist';

const MIME = {
  '.js':   'application/javascript',
  '.json': 'application/json',
  '.css':  'text/css',
  '.wasm': 'application/wasm',
};
export default defineConfig({
  site: 'https://dragonliu2018.github.io',
  base: '/',
  output: 'static',
  outDir: './dist',
  devToolbar: { enabled: false },
  // ClientRouter otherwise attaches hover-prefetch listeners to every one of
  // the thousands of article/category links on aggregate pages.
  prefetch: { prefetchAll: false },

  markdown: {
    remarkPlugins: [remarkHeadingNumbers, remarkMath],
    rehypePlugins: [
      rehypeKatex,
      rehypeArticleImages,
      rehypeInterview,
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

  vite: {
    plugins: [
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
