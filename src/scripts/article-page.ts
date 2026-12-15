import { initArticleActions } from './article-actions';
import { initArticleLightbox } from './article-lightbox';
import { initArticleToc } from './article-toc';
import { enhanceCodeBlocks } from './code-block';
import { initTreadmillReader } from './treadmill-reader';

let pageController: AbortController | null = null;
let cleanupToc: (() => void) | null = null;
let cleanupTreadmillReader: (() => void) | null = null;

function initArticlePage(): void {
  pageController?.abort();
  cleanupToc?.();
  cleanupTreadmillReader?.();
  pageController = null;
  cleanupToc = null;
  cleanupTreadmillReader = null;

  if (!document.querySelector('.article-col')) return;

  pageController = new AbortController();
  const { signal } = pageController;
  initArticleActions(signal);
  initArticleLightbox(signal);
  enhanceCodeBlocks(signal);
  cleanupToc = initArticleToc(signal);
  cleanupTreadmillReader = initTreadmillReader(signal);
}

initArticlePage();
document.addEventListener('astro:page-load', initArticlePage);
