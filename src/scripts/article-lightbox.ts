interface LightboxState {
  scale: number;
  x: number;
  y: number;
}

export function initArticleLightbox(signal: AbortSignal): void {
  const prose = document.querySelector<HTMLElement>('.prose');
  if (!prose) return;

  prose.addEventListener('click', (event) => {
    const image = event.target instanceof Element ? event.target.closest<HTMLImageElement>('img') : null;
    if (image) openLightbox(image.currentSrc || image.src, image.alt, signal);
  }, { signal });
}

function openLightbox(src: string, alt: string, pageSignal: AbortSignal): void {
  const overlay = document.createElement('div');
  overlay.className = 'img-lightbox';
  const image = document.createElement('img');
  image.src = src;
  image.alt = alt;
  overlay.appendChild(image);
  document.body.appendChild(overlay);
  document.body.style.overflow = 'hidden';

  const controller = new AbortController();
  const { signal } = controller;
  const state: LightboxState = { scale: 1, x: 0, y: 0 };
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let originX = 0;
  let originY = 0;
  let lastTap = 0;
  let tapX = 0;
  let tapY = 0;
  let pinchDistance = 0;
  let pinchScale = 1;

  const apply = () => {
    image.style.transform = `translate(${state.x}px,${state.y}px) scale(${state.scale})`;
  };
  const reset = () => {
    state.scale = 1;
    state.x = 0;
    state.y = 0;
    apply();
  };
  const zoomAt = (clientX: number, clientY: number) => {
    if (state.scale !== 1) return reset();
    const rect = overlay.getBoundingClientRect();
    state.scale = 2.5;
    state.x = (clientX - (rect.left + rect.width / 2)) * (1 - state.scale);
    state.y = (clientY - (rect.top + rect.height / 2)) * (1 - state.scale);
    apply();
  };
  const close = () => {
    if (!overlay.isConnected) return;
    controller.abort();
    overlay.remove();
    document.body.style.overflow = '';
  };
  const touchDistance = (touches: TouchList) => Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY,
  );

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  }, { signal });
  overlay.addEventListener('wheel', (event) => {
    event.preventDefault();
    state.scale = Math.max(1, Math.min(8, state.scale * Math.exp(-event.deltaY * 0.012)));
    if (state.scale === 1) reset(); else apply();
  }, { passive: false, signal });
  image.addEventListener('dblclick', (event) => {
    event.preventDefault();
    event.stopPropagation();
    zoomAt(event.clientX, event.clientY);
  }, { signal });
  image.addEventListener('mousedown', (event) => {
    dragging = true;
    startX = event.clientX;
    startY = event.clientY;
    originX = state.x;
    originY = state.y;
    event.preventDefault();
  }, { signal });
  window.addEventListener('mousemove', (event) => {
    if (!dragging) return;
    state.x = originX + event.clientX - startX;
    state.y = originY + event.clientY - startY;
    apply();
  }, { signal });
  window.addEventListener('mouseup', () => { dragging = false; }, { signal });
  window.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); }, { signal });

  image.addEventListener('touchstart', (event) => {
    if (event.touches.length === 1) {
      const touch = event.touches[0];
      const now = Date.now();
      if (now - lastTap < 300 && Math.abs(touch.clientX - tapX) < 30 && Math.abs(touch.clientY - tapY) < 30) {
        event.preventDefault();
        zoomAt(touch.clientX, touch.clientY);
        lastTap = 0;
      } else {
        lastTap = now;
        tapX = touch.clientX;
        tapY = touch.clientY;
        if (state.scale > 1) {
          dragging = true;
          startX = touch.clientX;
          startY = touch.clientY;
          originX = state.x;
          originY = state.y;
        }
      }
    } else if (event.touches.length === 2) {
      dragging = false;
      pinchDistance = touchDistance(event.touches);
      pinchScale = state.scale;
    }
  }, { passive: false, signal });
  image.addEventListener('touchmove', (event) => {
    event.preventDefault();
    if (event.touches.length === 1 && dragging) {
      const touch = event.touches[0];
      state.x = originX + touch.clientX - startX;
      state.y = originY + touch.clientY - startY;
      apply();
    } else if (event.touches.length === 2 && pinchDistance > 0) {
      state.scale = Math.max(1, Math.min(8, pinchScale * touchDistance(event.touches) / pinchDistance));
      if (state.scale === 1) reset(); else apply();
    }
  }, { passive: false, signal });
  image.addEventListener('touchend', (event) => {
    if (event.touches.length === 0) dragging = false;
    if (event.touches.length < 2) pinchDistance = 0;
  }, { signal });

  pageSignal.addEventListener('abort', close, { once: true });
}
