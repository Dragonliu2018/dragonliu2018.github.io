const OPEN_KEY = 'dragon-blog:sidebar-open-cats-v3';
const COLLAPSED_KEY = 'dragon-blog:sidebar-collapsed';
const WIDTH_KEY = 'dragon-blog:sidebar-width';
const SCROLL_KEY = 'dragon-blog:sidebar-scroll';
const DESKTOP_QUERY = '(min-width: 960px)';

const getSidebar = () => document.getElementById('g-sidebar') as HTMLElement | null;
const getBackdrop = () => document.getElementById('g-mob-backdrop') as HTMLElement | null;
const isDesktop = () => window.matchMedia(DESKTOP_QUERY).matches;

function readStorage(storage: Storage, key: string): string | null {
  try { return storage.getItem(key); } catch { return null; }
}

function writeStorage(storage: Storage, key: string, value: string): void {
  try { storage.setItem(key, value); } catch {}
}

function openMobile(): void {
  getSidebar()?.classList.add('mob-open');
  getBackdrop()?.classList.add('mob-open');
  document.body.style.overflow = 'hidden';
}

function closeMobile(): void {
  getSidebar()?.classList.remove('mob-open');
  getBackdrop()?.classList.remove('mob-open');
  document.body.style.overflow = '';
}

Object.assign(window, {
  openMobileSidebar: openMobile,
  closeMobileSidebar: closeMobile,
});

function saveOpenCategories(sidebar: HTMLElement): void {
  const keys = Array.from(sidebar.querySelectorAll<HTMLButtonElement>('.tree-cat.open'))
    .map((button) => button.dataset.key)
    .filter((key): key is string => Boolean(key));
  writeStorage(localStorage, OPEN_KEY, JSON.stringify(keys));
}

function setCategoryOpen(button: HTMLButtonElement, open: boolean): void {
  button.classList.toggle('open', open);
  button.nextElementSibling?.classList.toggle('open', open);
}

function openArticleAncestors(link: HTMLAnchorElement, sidebar: HTMLElement): void {
  let parent: HTMLElement | null = link.parentElement;
  while (parent && parent !== sidebar) {
    if (parent.classList.contains('tree-children')) {
      parent.classList.add('open');
      const button = parent.previousElementSibling;
      if (button instanceof HTMLButtonElement && button.classList.contains('tree-cat')) {
        button.classList.add('open');
      }
    }
    parent = parent.parentElement;
  }
}

function restoreOpenCategories(sidebar: HTMLElement): void {
  const saved = readStorage(localStorage, OPEN_KEY);
  if (saved === null) {
    sidebar.querySelectorAll<HTMLAnchorElement>('.tree-article')
      .forEach((link) => openArticleAncestors(link, sidebar));
    return;
  }

  let keys: string[] = [];
  try { keys = JSON.parse(saved); } catch {}
  const openKeys = new Set(keys);
  sidebar.querySelectorAll<HTMLButtonElement>('.tree-cat').forEach((button) => {
    setCategoryOpen(button, openKeys.has(button.dataset.key ?? ''));
  });
}

function syncCollapseLabel(sidebar: HTMLElement): void {
  const button = sidebar.querySelector<HTMLButtonElement>('#g-collapse-all');
  if (button) button.textContent = sidebar.querySelector('.tree-cat.open') ? '全部折叠' : '全部展开';
}

function syncActiveArticle(sidebar: HTMLElement): void {
  const currentPath = location.pathname.replace(/\/$/, '');
  let active: HTMLAnchorElement | null = null;

  sidebar.querySelectorAll<HTMLAnchorElement>('.tree-article').forEach((link) => {
    const matches = new URL(link.href, location.href).pathname.replace(/\/$/, '') === currentPath;
    link.classList.toggle('active', matches);
    if (matches) active = link;
  });

  if (!active) return;
  openArticleAncestors(active, sidebar);
  const scroller = sidebar.querySelector<HTMLElement>('#g-sidebar-scroll');
  requestAnimationFrame(() => {
    if (!active || !scroller) return;
    const scrollerRect = scroller.getBoundingClientRect();
    const linkRect = active.getBoundingClientRect();
    if (linkRect.top < scrollerRect.top || linkRect.bottom > scrollerRect.bottom) {
      scroller.scrollTop += (linkRect.top + linkRect.height / 2) - (scrollerRect.top + scrollerRect.height / 2);
    }
  });
}

function syncToggle(sidebar: HTMLElement, toggle: HTMLElement): void {
  const label = sidebar.classList.contains('collapsed') ? '展开侧边栏' : '折叠侧边栏';
  toggle.title = label;
  toggle.setAttribute('aria-label', label);
}

function restoreSidebarState(sidebar: HTMLElement): void {
  if (sidebar.dataset.restored) return;
  sidebar.dataset.restored = 'true';
  sidebar.classList.add('no-transition');
  restoreOpenCategories(sidebar);

  if (isDesktop()) {
    if (readStorage(localStorage, COLLAPSED_KEY) === 'true') sidebar.classList.add('collapsed');
    const width = readStorage(localStorage, WIDTH_KEY);
    if (width && !sidebar.classList.contains('collapsed')) sidebar.style.width = width;
  }

  const scroller = sidebar.querySelector<HTMLElement>('#g-sidebar-scroll');
  const savedScroll = Number(readStorage(sessionStorage, SCROLL_KEY));
  if (scroller && Number.isFinite(savedScroll)) scroller.scrollTop = savedScroll;

  syncActiveArticle(sidebar);
  syncCollapseLabel(sidebar);
  requestAnimationFrame(() => sidebar.classList.remove('no-transition'));
}

function saveScroll(): void {
  const scroller = document.getElementById('g-sidebar-scroll');
  if (scroller) writeStorage(sessionStorage, SCROLL_KEY, String(scroller.scrollTop));
}

function bindSidebar(): void {
  const sidebar = getSidebar();
  const backdrop = getBackdrop();
  const handle = document.getElementById('g-resize-handle') as HTMLElement | null;
  const toggle = document.getElementById('g-sidebar-toggle') as HTMLElement | null;
  if (!sidebar) return;

  restoreSidebarState(sidebar);
  if (sidebar.dataset.bound) return;
  sidebar.dataset.bound = 'true';

  sidebar.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('a') && !isDesktop()) closeMobile();

    if (target.closest('#g-collapse-all')) {
      const open = sidebar.querySelector('.tree-cat.open') === null;
      sidebar.querySelectorAll<HTMLButtonElement>('.tree-cat')
        .forEach((button) => setCategoryOpen(button, open));
      saveOpenCategories(sidebar);
      syncCollapseLabel(sidebar);
      return;
    }

    const category = target.closest<HTMLButtonElement>('.tree-cat');
    if (category) {
      setCategoryOpen(category, !category.classList.contains('open'));
      saveOpenCategories(sidebar);
      syncCollapseLabel(sidebar);
    }
  });

  backdrop?.addEventListener('click', closeMobile);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMobile();
  });
  document.addEventListener('astro:before-swap', saveScroll);
  window.addEventListener('pagehide', saveScroll);

  if (handle && toggle) {
    syncToggle(sidebar, toggle);
    toggle.addEventListener('click', (event) => {
      if (!isDesktop()) return;
      event.stopPropagation();
      const collapsed = sidebar.classList.toggle('collapsed');
      writeStorage(localStorage, COLLAPSED_KEY, String(collapsed));
      if (!collapsed) sidebar.style.width = readStorage(localStorage, WIDTH_KEY) ?? '240px';
      syncToggle(sidebar, toggle);
    });

    let dragging = false;
    let startX = 0;
    let startWidth = 0;
    handle.addEventListener('mousedown', (event) => {
      if (!isDesktop() || (event.target as HTMLElement).closest('.sidebar-toggle')) return;
      if (sidebar.classList.contains('collapsed')) {
        sidebar.classList.remove('collapsed');
        writeStorage(localStorage, COLLAPSED_KEY, 'false');
        syncToggle(sidebar, toggle);
      }
      dragging = true;
      startX = event.clientX;
      startWidth = sidebar.offsetWidth;
      handle.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      sidebar.style.transition = 'none';
      event.preventDefault();
    });
    document.addEventListener('mousemove', (event) => {
      if (dragging) sidebar.style.width = Math.min(480, Math.max(120, startWidth + event.clientX - startX)) + 'px';
    });
    document.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      handle.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      sidebar.style.transition = '';
      writeStorage(localStorage, WIDTH_KEY, sidebar.style.width);
    });
  }

  const tip = document.getElementById('g-sidebar-tip')
    ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'g-sidebar-tip' }));
  let hideTimer = 0;
  sidebar.addEventListener('mouseover', (event) => {
    const link = (event.target as HTMLElement).closest<HTMLElement>('.tree-article');
    if (!link || link.contains(event.relatedTarget as Node | null)) return;
    window.clearTimeout(hideTimer);
    tip.textContent = link.querySelector('.tree-article-title')?.textContent?.trim() ?? '';
    if (!tip.textContent) return;
    tip.classList.remove('visible');
    const rect = link.getBoundingClientRect();
    const left = rect.right + 10;
    tip.style.top = rect.top + rect.height / 2 + 'px';
    tip.style.left = left + 'px';
    tip.style.right = '';
    requestAnimationFrame(() => {
      if (left + tip.offsetWidth > window.innerWidth - 12) {
        tip.style.left = '';
        tip.style.right = window.innerWidth - rect.left + 10 + 'px';
      }
      tip.classList.add('visible');
    });
  });
  sidebar.addEventListener('mouseout', (event) => {
    const link = (event.target as HTMLElement).closest<HTMLElement>('.tree-article');
    if (!link || link.contains(event.relatedTarget as Node | null)) return;
    hideTimer = window.setTimeout(() => tip.classList.remove('visible'), 80);
  });
}

function onPageLoad(): void {
  const sidebar = getSidebar();
  if (!sidebar) return;
  bindSidebar();
  closeMobile();
  syncActiveArticle(sidebar);
  syncCollapseLabel(sidebar);
}

onPageLoad();
document.addEventListener('astro:page-load', onPageLoad);
