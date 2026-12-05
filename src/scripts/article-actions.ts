function copyText(value: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(value).catch(() => copyFallback(value));
  }
  return copyFallback(value);
}

function copyFallback(value: string): Promise<void> {
  const input = document.createElement('textarea');
  input.value = value;
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  const copied = document.execCommand('copy');
  input.remove();
  return copied ? Promise.resolve() : Promise.reject(new Error('Copy failed'));
}

export function initArticleActions(signal: AbortSignal): void {
  const sourceLink = document.querySelector<HTMLAnchorElement>('a.source-path-link[data-vscode-url]');
  if (sourceLink && /^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/.test(location.hostname)) {
    const filePath = sourceLink.textContent?.trim() ?? '';
    sourceLink.removeAttribute('target');
    sourceLink.removeAttribute('rel');
    sourceLink.href = '#';
    sourceLink.title = '点击复制路径，然后在 VS Code 中 Cmd+P 粘贴打开';
    sourceLink.addEventListener('click', (event) => {
      event.preventDefault();
      copyText(filePath).then(() => {
        const original = sourceLink.textContent;
        sourceLink.textContent = '已复制! Cmd+P 粘贴打开 →';
        sourceLink.style.color = '#3fb950';
        window.setTimeout(() => {
          if (!sourceLink.isConnected) return;
          sourceLink.textContent = original;
          sourceLink.style.color = '';
        }, 2000);
      });
    }, { signal });
  }

  const categoryButton = document.querySelector<HTMLButtonElement>('.category-copy-button');
  categoryButton?.addEventListener('click', () => {
    const value = categoryButton.dataset.categoryCopy ?? '';
    copyText(value).then(() => {
      const label = categoryButton.querySelector<HTMLElement>('[data-copy-label]');
      categoryButton.classList.add('is-copied');
      if (label) label.textContent = '已复制';
      window.setTimeout(() => {
        if (!categoryButton.isConnected) return;
        categoryButton.classList.remove('is-copied');
        if (label) label.textContent = '复制';
      }, 1600);
    }).catch(() => {
      categoryButton.title = '复制失败，请手动选择分类路径';
    });
  }, { signal });
}
