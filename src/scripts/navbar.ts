import { quotes, type Quote } from '../data/quotes';

const SHOW_MS = 12_000;
const FADE_MS = 500;
const PERIOD_MS = SHOW_MS + FADE_MS;
const CLOCK_KEY = 'dragon-blog:quote-clock:v1';
const CONTEXT_WORDS = new Set(['SGLang', 'xLLM', 'vLLM', 'Linux', 'C++', 'Rust']);

function readQuoteClock(): number {
  const now = Date.now();
  try {
    const stored = Number(sessionStorage.getItem(CLOCK_KEY));
    if (Number.isFinite(stored) && stored > 0 && stored <= now) return stored;
    sessionStorage.setItem(CLOCK_KEY, String(now));
  } catch {
    // The in-page cycle still works when sessionStorage is unavailable.
  }
  return now;
}

function initQuoteCycle(): void {
  const text = document.getElementById('nav-quote-text');
  const author = document.getElementById('nav-quote-author');
  if (!text || !author || quotes.length === 0 || text.dataset.cycle) return;

  text.dataset.cycle = '1';
  const startedAt = readQuoteClock();

  const setQuote = (quote: Quote) => {
    text.textContent = `“${quote.text}”`;
    text.dataset.script = /[\u3400-\u9fff\uf900-\ufaff]/.test(quote.text) ? 'cjk' : 'latin';
    author.textContent = quote.author ? `— ${quote.author}` : '';
  };

  const sync = () => {
    if (!text.isConnected || !author.isConnected) return;
    const elapsed = Math.max(0, Date.now() - startedAt);
    const phase = elapsed % PERIOD_MS;
    const index = Math.floor(elapsed / PERIOD_MS) % quotes.length;
    const fading = phase >= SHOW_MS;

    setQuote(quotes[index]);
    text.classList.toggle('fade', fading);
    author.classList.toggle('fade', fading);

    const remaining = fading ? PERIOD_MS - phase : SHOW_MS - phase;
    window.setTimeout(sync, Math.max(16, Math.ceil(remaining) + 1));
  };

  sync();
}

function syncNavState(): void {
  const nav = document.querySelector<HTMLElement>('.nav');
  const logo = nav?.querySelector<HTMLElement>('.nav-logo');
  if (!nav || !logo) return;

  const requestedWord = document.body.dataset.logoWord;
  const word = requestedWord && CONTEXT_WORDS.has(requestedWord) ? requestedWord : 'AI';
  const shouldAnimate = document.body.dataset.animateLogo === 'true';
  nav.dataset.logoWord = word;

  logo.classList.remove('animate-on-entry');
  if (shouldAnimate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    void logo.offsetWidth;
    logo.classList.add('animate-on-entry');
    if (word !== 'AI') {
      logo.querySelector<SVGAnimateMotionElement>(`[data-logo-motion="${word}"]`)?.beginElement();
    }
  }

  const showBack = document.body.dataset.showBack === 'true';
  const backGroup = nav.querySelector<HTMLElement>('.nav-back-group');
  const backButton = nav.querySelector<HTMLButtonElement>('.nav-back-btn');
  backGroup?.classList.toggle('is-placeholder', !showBack);
  if (backGroup) {
    if (showBack) backGroup.removeAttribute('aria-hidden');
    else backGroup.setAttribute('aria-hidden', 'true');
  }
  if (backButton) {
    backButton.disabled = !showBack;
    backButton.tabIndex = showBack ? 0 : -1;
  }
}

function initNavbar(): void {
  initQuoteCycle();
  syncNavState();
}

initNavbar();
document.addEventListener('astro:page-load', initNavbar);
