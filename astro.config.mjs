import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { rehypeArticleImages } from './scripts/rehype-article-images.mjs';
import { pagefindDevPlugin } from './scripts/pagefind-dev.mjs';
export default defineConfig({
  site: 'https://dragonliu2018.github.io',
  base: '/',
  output: 'static',
  outDir: './dist',
  devToolbar: { enabled: false },
  // ClientRouter otherwise attaches hover-prefetch listeners to every one of
  // the thousands of article/category links on aggregate pages.
  prefetch: { prefetchAll: false },

  // Markdown images kept beside their articles are processed by Astro's image
  // service. The constrained layout emits intrinsic dimensions and responsive
  // srcsets so figures do not shift while loading or waste bandwidth on small
  // screens.
  image: {
    layout: 'constrained',
    responsiveStyles: true,
  },

  markdown: {
    processor: unified({
      remarkPlugins: [remarkMath],
      rehypePlugins: [rehypeKatex, rehypeArticleImages],
    }),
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
    plugins: [pagefindDevPlugin()],
  },
});
