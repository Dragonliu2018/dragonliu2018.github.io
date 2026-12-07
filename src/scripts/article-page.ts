import { initArticleActions } from './article-actions';
import { initArticleLightbox } from './article-lightbox';
import { initArticleToc } from './article-toc';
import { enhanceCodeBlocks } from './code-block';

let pageController: AbortController | null = null;
let cleanupToc: (() => void) | null = null;

function initArticlePage(): void {
  pageController?.abort();
  cleanupToc?.();
  pageController = null;
  cleanupToc = null;

  if (!document.querySelector('.article-col')) return;

  pageController = new AbortController();
  const { signal } = pageController;
  initArticleActions(signal);
  initArticleLightbox(signal);
  enhanceCodeBlocks(signal);
  cleanupToc = initArticleToc(signal);
}

initArticlePage();
document.addEventListener('astro:page-load', initArticlePage);
