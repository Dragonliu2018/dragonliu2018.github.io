import { defineConfig } from 'astro/config';
import { existsSync, readFileSync } from 'fs';
import { join, extname } from 'path';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { rehypeArticleImages } from './scripts/rehype-article-images.mjs';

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
    remarkPlugins: [remarkMath],
    rehypePlugins: [
      rehypeKatex,
      rehypeArticleImages,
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
