/**
 * article-toc.ts — 文章目录交互
 * 包含：阅读进度条、桌面端回到顶部、桌面端 TOC 折叠/拖拽、
 *       移动端 TOC 抽屉、IntersectionObserver 当前章节高亮
 */

export function initArticleToc(signal?: AbortSignal): () => void {
const bar = document.getElementById('progress-bar');
const scroll = document.querySelector<HTMLElement>('.main-scroll');
if (!bar || !scroll) return () => {};
const scrollHost = scroll;
const isDesktop = () => window.matchMedia('(min-width: 960px)').matches;

// ── 阅读进度条 + 桌面端回到顶部 ─────────────────────────────
const backToTop = document.getElementById('back-to-top') as HTMLElement | null;
const treadmillEntry = document.getElementById('treadmill-entry') as HTMLButtonElement | null;
function updateFloatingAction(top = scrollHost.scrollTop) {
  const showBackToTop = isDesktop() && top > 300;
  backToTop?.classList.toggle('visible', showBackToTop);
  treadmillEntry?.classList.toggle('is-replaced', showBackToTop);
  if (backToTop) {
    backToTop.setAttribute('aria-hidden', String(!showBackToTop));
    backToTop.tabIndex = showBackToTop ? 0 : -1;
  }
  if (treadmillEntry) {
    treadmillEntry.setAttribute('aria-hidden', String(showBackToTop));
    treadmillEntry.tabIndex = showBackToTop ? -1 : 0;
  }
}

if (scroll) {
  let progressFrame = 0;
  scroll.addEventListener('scroll', () => {
    if (progressFrame) return;
    progressFrame = requestAnimationFrame(() => {
      progressFrame = 0;
      const top = scroll.scrollTop;
      const range = Math.max(1, scroll.scrollHeight - scroll.clientHeight);
      bar.style.width = (top / range * 100) + '%';
      updateFloatingAction(top);
    });
  }, { passive: true, signal });
}
backToTop?.addEventListener('click', () => {
  scroll?.scrollTo({ top: 0, behavior: 'smooth' });
}, { signal });
window.addEventListener('resize', () => updateFloatingAction(), { passive: true, signal });
updateFloatingAction();

// ── TOC：点击平滑滚动（TOC 在 main-scroll 外，需手动处理）──
const tocLinks   = document.querySelectorAll<HTMLAnchorElement>('.toc-link');
const headingEls = document.querySelectorAll<HTMLElement>('article h2[id], article h3[id], article h4[id]');

function headingId(link: HTMLAnchorElement) {
  try { return decodeURIComponent(link.hash.slice(1)); }
  catch { return link.hash.slice(1); }
}

function fragmentUrl(id: string) {
  const url = new URL(window.location.href);
  url.hash = id;
  return url;
}

function replaceFragment(id: string) {
  const url = fragmentUrl(id);
  history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

let highlightTimer = 0;
function highlightHeading(target: HTMLElement) {
  document.querySelector('.heading-link-target')?.classList.remove('heading-link-target');
  target.classList.add('heading-link-target');
  window.clearTimeout(highlightTimer);
  highlightTimer = window.setTimeout(() => target.classList.remove('heading-link-target'), 1600);
}

let toastTimer = 0;
function showLinkToast(message: string) {
  let toast = document.querySelector<HTMLElement>('.heading-link-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'heading-link-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.append(toast);
  }
  toast.textContent = message;
  toast.dataset.visible = 'true';
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { if (toast) toast.dataset.visible = 'false'; }, 1600);
}

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const input = document.createElement('textarea');
    input.value = value;
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.append(input);
    input.select();
    const copied = document.execCommand('copy');
    input.remove();
    return copied;
  }
}

function scrollToHeading(target: HTMLElement) {
  const desktop = window.matchMedia('(min-width: 960px)').matches;
  const offset = 68;
  if (desktop && scroll) {
    scroll.scrollBy({ top: target.getBoundingClientRect().top - scroll.getBoundingClientRect().top - offset, behavior: 'smooth' });
  } else {
    window.scrollBy({ top: target.getBoundingClientRect().top - offset, behavior: 'smooth' });
  }
}

tocLinks.forEach(link => {
  link.addEventListener('click', e => {
    e.preventDefault();
    const id = headingId(link);
    const target = id ? document.getElementById(id) : null;
    if (!target || !scroll) return;
    replaceFragment(id);
    highlightHeading(target);
    scrollToHeading(target);
  });
});

// Every rendered heading already has an Astro-generated slug. Reuse it as a
// block-level permalink so authors never need to maintain extra metadata.
headingEls.forEach(heading => {
  if (heading.querySelector(':scope > .heading-permalink')) return;
  const permalink = document.createElement('a');
  permalink.className = 'heading-permalink';
  permalink.href = `#${encodeURIComponent(heading.id)}`;
  permalink.setAttribute('aria-label', `复制“${heading.textContent?.trim() ?? '此标题'}”的链接`);
  permalink.setAttribute('data-pagefind-ignore', 'all');
  permalink.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.6 13.4a4 4 0 0 0 5.7.1l2.1-2.1a4 4 0 0 0-5.7-5.7l-1.2 1.2m1.9 3.7a4 4 0 0 0-5.7-.1l-2.1 2.1a4 4 0 0 0 5.7 5.7l1.2-1.2"/></svg>';
  permalink.addEventListener('click', async event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    replaceFragment(heading.id);
    highlightHeading(heading);
    scrollToHeading(heading);
    showLinkToast(await copyText(fragmentUrl(heading.id).href) ? '已复制此处链接' : '复制失败，请从地址栏复制');
  });
  heading.append(permalink);
});

// ── TOC：折叠 / 展开 ───────────────────────────────────────
const tocPanel  = document.getElementById('g-toc-panel') as HTMLElement | null;
const tocToggle = document.getElementById('g-toc-toggle') as HTMLButtonElement | null;
const tocHandle = document.getElementById('g-toc-handle') as HTMLElement | null;

if (tocPanel && tocHandle && tocToggle && isDesktop()) {
  const collapsed = localStorage.getItem('dragon-blog:toc-collapsed') === 'true';
  tocPanel.classList.toggle('collapsed', collapsed);
  if (!collapsed) {
    tocPanel.style.width = localStorage.getItem('dragon-blog:toc-width') ?? '160px';
  }

  if (tocPanel.classList.contains('collapsed')) {
    tocToggle.title = '展开目录';
    tocToggle.setAttribute('aria-label', '展开目录');
  }

  // 折叠 / 展开按钮
  tocToggle.addEventListener('click', e => {
    e.stopPropagation();
    const nowCollapsed = tocPanel.classList.toggle('collapsed');
    tocToggle.title = nowCollapsed ? '展开目录' : '折叠目录';
    tocToggle.setAttribute('aria-label', nowCollapsed ? '展开目录' : '折叠目录');
    localStorage.setItem('dragon-blog:toc-collapsed', String(nowCollapsed));
    if (!nowCollapsed) {
      tocPanel.style.width = localStorage.getItem('dragon-blog:toc-width') ?? '160px';
    }
  });

  // 拖拽 resize
  let dragging = false, startX = 0, startW = 0;
  tocHandle.addEventListener('mousedown', (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('.toc-toggle')) return;
    // 折叠时拖拽先展开
    if (tocPanel.classList.contains('collapsed')) {
      tocPanel.classList.remove('collapsed');
      localStorage.setItem('dragon-blog:toc-collapsed', 'false');
    }
    dragging = true; startX = e.clientX; startW = tocPanel.offsetWidth;
    tocHandle.classList.add('dragging');
    document.body.style.cursor    = 'col-resize';
    document.body.style.userSelect = 'none';
    tocPanel.style.transition = 'none';   // 拖拽时关闭动画
    e.preventDefault();
  });
  document.addEventListener('mousemove', (e: MouseEvent) => {
    if (!dragging) return;
    const w = Math.min(320, Math.max(80, startW + e.clientX - startX));
    tocPanel.style.width = w + 'px';
  }, { signal });
  document.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    tocHandle.classList.remove('dragging');
    document.body.style.cursor    = '';
    document.body.style.userSelect = '';
    tocPanel.style.transition = '';       // 恢复动画
    localStorage.setItem('dragon-blog:toc-width', tocPanel.style.width);
  }, { signal });
}

// ── 移动端目录：右下角 tab + 左侧滑入面板 ──────────────────
const mobTab      = document.getElementById('mob-toc-tab')      as HTMLElement | null;
const mobBackdrop = document.getElementById('mob-toc-backdrop') as HTMLElement | null;
const mobPanel    = document.getElementById('mob-toc-panel')    as HTMLElement | null;
const mobClose    = document.getElementById('mob-toc-close')    as HTMLElement | null;
const mobLinks    = document.querySelectorAll<HTMLAnchorElement>('.mob-toc-link');

function openMobToc() {
  mobBackdrop?.classList.add('open');
  mobPanel?.classList.add('open');
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => {
    mobPanel?.querySelector<HTMLElement>('.mob-toc-link.active')
      ?.scrollIntoView({ block: 'nearest' });
  });
}
function closeMobToc() {
  mobBackdrop?.classList.remove('open');
  mobPanel?.classList.remove('open');
  document.body.style.overflow = '';
}

mobTab?.addEventListener('click', openMobToc);
mobClose?.addEventListener('click', closeMobToc);
mobBackdrop?.addEventListener('click', closeMobToc);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMobToc(); }, { signal });

mobLinks.forEach(link => {
  link.addEventListener('click', e => {
    e.preventDefault();
    const id = link.dataset.id;
    closeMobToc();
    const target = id ? document.getElementById(id) : null;
    if (id && target) {
      replaceFragment(id);
      highlightHeading(target);
      setTimeout(() => {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 300);
    }
  });
});

// ── TOC：高亮当前章节（桌面 + 移动共用）────────────────────
let headingObserver: IntersectionObserver | null = null;
if (headingEls.length) {
  const setActive = (id: string) => {
    tocLinks.forEach(a => a.classList.toggle('active', a.getAttribute('href') === `#${id}`));
    mobLinks.forEach(a => a.classList.toggle('active', a.dataset.id === id));
  };

  // 桌面端：root = .main-scroll；移动端：root = null（视口）
  const obsRoot   = isDesktop() ? scroll : null;
  const obsMargin = '-52px 0px -55% 0px';

  headingObserver = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (e.isIntersecting) setActive(e.target.getAttribute('id') ?? '');
    }
  }, { root: obsRoot, rootMargin: obsMargin });

  headingEls.forEach(h => headingObserver?.observe(h));
}

if (location.hash) {
  requestAnimationFrame(() => {
    let target: HTMLElement | null = null;
    try { target = document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch { /* Invalid URI. */ }
    if (target?.matches('h2, h3, h4')) highlightHeading(target);
  });
}

return () => headingObserver?.disconnect();
}
