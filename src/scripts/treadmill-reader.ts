const MIN_SPEED = 8;
const MAX_SPEED = 32;
const SPEED_STEP = 4;
const DEFAULT_SPEED = 16;
const SPEED_KEY = 'dragon-blog:treadmill-speed';
const PROGRESS_PREFIX = 'dragon-blog:treadmill-progress:';
const FOCUS_RATIO = 0.46;

type ScrollHost = HTMLElement | Window;

type WakeLockSentinelLike = {
  release: () => Promise<void>;
  addEventListener: (type: 'release', listener: () => void, options?: AddEventListenerOptions) => void;
};

type NavigatorWithWakeLock = Navigator & {
  wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
};

function clamp(value: number, minimum = 0, maximum = 1): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function readNumber(key: string, fallback: number): number {
  try {
    const stored = localStorage.getItem(key);
    if (stored === null || stored.trim() === '') return fallback;
    const value = Number(stored);
    return Number.isFinite(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function writeNumber(key: string, value: number): void {
  try { localStorage.setItem(key, String(value)); } catch { /* Storage may be unavailable. */ }
}

function isWindow(host: ScrollHost): host is Window {
  return host === window;
}

function scrollTop(host: ScrollHost): number {
  return isWindow(host) ? window.scrollY : host.scrollTop;
}

function viewportHeight(host: ScrollHost): number {
  return isWindow(host) ? window.innerHeight : host.clientHeight;
}

function setScrollTop(host: ScrollHost, top: number): void {
  if (isWindow(host)) window.scrollTo({ top, behavior: 'instant' });
  else host.scrollTop = top;
}

function documentOffset(element: HTMLElement, host: ScrollHost): number {
  if (isWindow(host)) return window.scrollY + element.getBoundingClientRect().top;
  return host.scrollTop + element.getBoundingClientRect().top - host.getBoundingClientRect().top;
}

function speedLabel(speed: number): string {
  return `${(speed / DEFAULT_SPEED).toFixed(2).replace(/0$/, '')}×`;
}

export function initTreadmillReader(signal: AbortSignal): () => void {
  const entry = document.getElementById('treadmill-entry') as HTMLButtonElement;
  const reader = document.getElementById('treadmill-reader') as HTMLElement;
  const mainScroll = document.querySelector<HTMLElement>('.main-scroll') as HTMLElement;
  const header = document.querySelector<HTMLElement>('.article-header') as HTMLElement;
  const prose = document.querySelector<HTMLElement>('.prose') as HTMLElement;
  const exitButton = document.getElementById('treadmill-exit') as HTMLButtonElement;
  const toggleButton = document.getElementById('treadmill-toggle') as HTMLButtonElement;
  const slowerButton = document.getElementById('treadmill-slower') as HTMLButtonElement;
  const fasterButton = document.getElementById('treadmill-faster') as HTMLButtonElement;
  const speedOutput = document.getElementById('treadmill-speed') as HTMLOutputElement;
  const percentOutput = document.getElementById('treadmill-percent') as HTMLOutputElement;
  const progressFill = document.getElementById('treadmill-progress-fill') as HTMLElement;
  const status = document.getElementById('treadmill-status') as HTMLElement;

  if (!entry || !reader || !mainScroll || !header || !prose || !exitButton || !toggleButton
    || !slowerButton || !fasterButton || !speedOutput || !percentOutput || !progressFill || !status) {
    return () => {};
  }

  let active = false;
  let running = false;
  let completed = false;
  let frame = 0;
  let lastFrameAt = 0;
  let animationTop = 0;
  let lastPersistAt = 0;
  let headingPauseUntil = 0;
  let idleTimer = 0;
  let speed = clamp(readNumber(SPEED_KEY, DEFAULT_SPEED), MIN_SPEED, MAX_SPEED);
  let wakeLock: WakeLockSentinelLike | null = null;
  let ownsFullscreen = false;
  let pausedHeadings = new WeakSet<HTMLElement>();

  const normalHost = (): ScrollHost => window.matchMedia('(min-width: 960px)').matches ? mainScroll : window;
  const currentHost = (): ScrollHost => active ? mainScroll : normalHost();
  const progressKey = (): string => {
    const pathname = location.pathname.replace(/\/+$/, '') || '/';
    return `${PROGRESS_PREFIX}${pathname}`;
  };

  function metrics(host = currentHost()): { start: number; end: number; range: number } {
    const focusOffset = viewportHeight(host) * FOCUS_RATIO;
    const start = Math.max(0, documentOffset(header, host) - focusOffset);
    const proseBottom = documentOffset(prose, host) + prose.offsetHeight;
    const end = Math.max(start, proseBottom - focusOffset);
    return { start, end, range: Math.max(1, end - start) };
  }

  function readingProgress(host = currentHost()): number {
    const { start, range } = metrics(host);
    return clamp((scrollTop(host) - start) / range);
  }

  function scrollToProgress(progress: number, host = currentHost()): void {
    const { start, range } = metrics(host);
    setScrollTop(host, start + range * clamp(progress));
  }

  function renderProgress(progress = readingProgress()): void {
    const rounded = Math.round(progress * 100);
    progressFill.style.width = `${(progress * 100).toFixed(2)}%`;
    percentOutput.value = `${rounded}%`;
    percentOutput.textContent = `${rounded}%`;
  }

  function persistProgress(force = false): void {
    const now = performance.now();
    if (!force && now - lastPersistAt < 900) return;
    lastPersistAt = now;
    writeNumber(progressKey(), readingProgress());
  }

  function showControls(): void {
    reader.classList.remove('is-idle');
    window.clearTimeout(idleTimer);
    if (active && running) {
      idleTimer = window.setTimeout(() => reader.classList.add('is-idle'), 3200);
    }
  }

  async function releaseWakeLock(): Promise<void> {
    const lock = wakeLock;
    wakeLock = null;
    if (lock) await lock.release().catch(() => {});
  }

  async function acquireWakeLock(): Promise<void> {
    if (!active || !running || document.visibilityState !== 'visible' || wakeLock) return;
    try {
      const lock = await (navigator as NavigatorWithWakeLock).wakeLock?.request('screen');
      if (!lock) return;
      wakeLock = lock;
      lock.addEventListener('release', () => {
        if (wakeLock === lock) wakeLock = null;
      }, { once: true });
    } catch { /* Unsupported or denied; reading still works. */ }
  }

  function setRunning(next: boolean, message?: string, persist = true): void {
    running = active && next;
    toggleButton.setAttribute('aria-pressed', String(running));
    toggleButton.setAttribute('aria-label', running ? '暂停自动阅读' : (completed ? '从头重新阅读' : '开始自动阅读'));
    status.textContent = message ?? (running ? '自动阅读中' : '已暂停');
    lastFrameAt = 0;
    showControls();

    if (running) {
      animationTop = mainScroll.scrollTop;
      void acquireWakeLock();
      if (!frame) frame = requestAnimationFrame(tick);
    } else {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (persist) persistProgress(true);
      void releaseWakeLock();
    }
  }

  function focusMultiplier(timestamp: number): number {
    const focused = document.elementFromPoint(window.innerWidth / 2, window.innerHeight * FOCUS_RATIO) as HTMLElement | null;
    const heading = focused?.closest<HTMLElement>('h2, h3, h4');
    if (heading && !pausedHeadings.has(heading)) {
      pausedHeadings.add(heading);
      headingPauseUntil = timestamp + 800;
    }
    if (timestamp < headingPauseUntil) return 0;
    if (focused?.closest('figure, pre, table, .katex-display, .viz-iframe')) return .55;
    if (focused?.closest('blockquote, details')) return .75;
    return 1;
  }

  function tick(timestamp: number): void {
    frame = 0;
    if (!active || !running) return;
    // Preserve the selected speed on low-refresh displays and throttled frames,
    // while capping long browser stalls so the article never jumps far ahead.
    const elapsed = lastFrameAt ? Math.min(1000, timestamp - lastFrameAt) : 0;
    lastFrameAt = timestamp;
    const { end } = metrics(mainScroll);
    // Keep a fractional position separately. Some browsers expose scrollTop as
    // whole pixels, so repeatedly adding a sub-pixel delta would otherwise
    // round back to the same position on every animation frame.
    animationTop = Math.min(end, animationTop + speed * focusMultiplier(timestamp) * elapsed / 1000);
    mainScroll.scrollTop = animationTop;
    const progress = readingProgress(mainScroll);
    renderProgress(progress);
    persistProgress();

    if (animationTop >= end - .5 || progress >= .9995) {
      completed = true;
      renderProgress(1);
      setRunning(false, '阅读完成');
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  function adjustSpeed(delta: number): void {
    speed = clamp(speed + delta, MIN_SPEED, MAX_SPEED);
    writeNumber(SPEED_KEY, speed);
    speedOutput.value = speedLabel(speed);
    speedOutput.textContent = speedLabel(speed);
    status.textContent = `滚动速度 ${speedLabel(speed)}`;
    showControls();
  }

  function toggle(): void {
    if (completed) {
      completed = false;
      scrollToProgress(0, mainScroll);
      renderProgress(0);
    }
    setRunning(!running);
  }

  function enter(): void {
    if (active) return;
    const hostBefore = normalHost();
    const current = readingProgress(hostBefore);
    const saved = clamp(readNumber(progressKey(), 0));
    const resumeAt = current > .02 ? current : saved;

    active = true;
    completed = resumeAt >= .9995;
    pausedHeadings = new WeakSet<HTMLElement>();
    headingPauseUntil = 0;
    document.body.dataset.treadmillReading = 'true';
    reader.hidden = false;
    entry.setAttribute('aria-expanded', 'true');
    speedOutput.value = speedLabel(speed);
    speedOutput.textContent = speedLabel(speed);
    setRunning(false, completed ? '上次已阅读完成' : '准备好后开始', false);
    showControls();
    reader.focus({ preventScroll: true });

    requestAnimationFrame(() => {
      scrollToProgress(resumeAt, mainScroll);
      renderProgress(resumeAt);
    });

    if (document.fullscreenEnabled && !document.fullscreenElement) {
      void document.documentElement.requestFullscreen().then(() => {
        ownsFullscreen = document.fullscreenElement === document.documentElement;
        if (!active && ownsFullscreen) {
          ownsFullscreen = false;
          void document.exitFullscreen().catch(() => {});
        }
      }).catch(() => {});
    }
  }

  function exit(): void {
    if (!active) return;
    const progress = readingProgress(mainScroll);
    setRunning(false);
    active = false;
    document.body.removeAttribute('data-treadmill-reading');
    reader.hidden = true;
    reader.classList.remove('is-idle');
    entry.setAttribute('aria-expanded', 'false');
    window.clearTimeout(idleTimer);
    writeNumber(progressKey(), progress);

    requestAnimationFrame(() => {
      scrollToProgress(progress, normalHost());
      const visibleAction = entry.classList.contains('is-replaced')
        ? (document.getElementById('back-to-top') as HTMLButtonElement | null)
        : entry;
      visibleAction?.focus({ preventScroll: true });
    });
    const shouldExitFullscreen = ownsFullscreen;
    ownsFullscreen = false;
    if (shouldExitFullscreen && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }

  function pauseForManualInput(event: Event): void {
    if (!active || !running) return;
    const target = event.target as Element | null;
    if (target?.closest('[data-treadmill-controls]')) return;
    setRunning(false, '已因手动操作暂停');
  }

  entry.addEventListener('click', enter, { signal });
  exitButton.addEventListener('click', exit, { signal });
  toggleButton.addEventListener('click', toggle, { signal });
  slowerButton.addEventListener('click', () => adjustSpeed(-SPEED_STEP), { signal });
  fasterButton.addEventListener('click', () => adjustSpeed(SPEED_STEP), { signal });
  mainScroll.addEventListener('wheel', pauseForManualInput, { passive: true, signal });
  mainScroll.addEventListener('touchstart', pauseForManualInput, { passive: true, signal });
  mainScroll.addEventListener('pointerdown', pauseForManualInput, { passive: true, signal });
  document.addEventListener('pointermove', showControls, { passive: true, signal });
  document.addEventListener('keydown', (event) => {
    if (!active || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      exit();
    } else if (event.key === ' ' || event.code === 'Space') {
      event.preventDefault();
      toggle();
    } else if (event.key === 'ArrowLeft' || event.key === '-') {
      event.preventDefault();
      adjustSpeed(-SPEED_STEP);
    } else if (event.key === 'ArrowRight' || event.key === '+' || event.key === '=') {
      event.preventDefault();
      adjustSpeed(SPEED_STEP);
    } else if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) {
      pauseForManualInput(event);
    }
  }, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && running) setRunning(false, '页面离开后已暂停');
    else if (running) void acquireWakeLock();
  }, { signal });
  document.addEventListener('fullscreenchange', () => {
    if (active && ownsFullscreen && !document.fullscreenElement) exit();
  }, { signal });
  document.addEventListener('astro:before-swap', exit, { signal });
  window.addEventListener('resize', () => active && renderProgress(), { passive: true, signal });

  speedOutput.value = speedLabel(speed);
  speedOutput.textContent = speedLabel(speed);

  const cleanup = (): void => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    window.clearTimeout(idleTimer);
    void releaseWakeLock();
    ownsFullscreen = false;
    if (active) {
      active = false;
      document.body.removeAttribute('data-treadmill-reading');
    }
  };
  signal.addEventListener('abort', cleanup, { once: true });
  return cleanup;
}
