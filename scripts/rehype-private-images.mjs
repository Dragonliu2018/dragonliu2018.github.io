import { existsSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

function isInside(root, candidate) {
  const rel = relative(root, candidate);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function encodePath(pathname) {
  return pathname
    .split(sep)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/**
 * Resolve a repository-relative Corvus image reference to its deployed URL.
 *
 * Corvus Markdown deliberately stores paths such as `../../imgs/topic/a.png`
 * so GitHub and editors can render the repository on its own. The private site
 * copies `Corvus/imgs/` to `<output>/imgs/`; this helper bridges the two forms.
 */
export function resolvePrivateImageReference({
  sourcePath,
  src,
  articleRoot,
  imageRoot,
  base = '',
}) {
  if (!sourcePath || typeof src !== 'string' || !src) return null;

  const sourceFile = resolve(sourcePath);
  const articles = resolve(articleRoot);
  const images = resolve(imageRoot);
  if (!isInside(articles, sourceFile)) return null;

  // Root-absolute URLs, external URLs, data URIs and anchors are already in
  // their final form and must not be interpreted as repository files.
  if (
    src.startsWith('/') ||
    src.startsWith('#') ||
    src.startsWith('//') ||
    /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(src)
  ) {
    return null;
  }

  const match = src.match(/^([^?#]*)([?#].*)?$/);
  if (!match || !match[1]) return null;

  let decodedPath;
  try {
    decodedPath = decodeURI(match[1]).replace(/\\/g, '/');
  } catch {
    return null;
  }

  const imageFile = resolve(dirname(sourceFile), decodedPath);
  if (!isInside(images, imageFile)) return null;
  if (!existsSync(imageFile)) {
    throw new Error(`Corvus image not found: ${src} (referenced by ${sourcePath})`);
  }

  const basePath = String(base).replace(/^\/+|\/+$/g, '');
  const normalizedBase = basePath ? `/${basePath}` : '';
  const imagePath = encodePath(relative(images, imageFile));
  return `${normalizedBase}/imgs/${imagePath}${match[2] ?? ''}`;
}

function rewriteImages(node, options, sourcePath) {
  if (!node || typeof node !== 'object') return;

  if (node.type === 'element' && node.tagName === 'img') {
    const src = node.properties?.src;
    const rewritten = resolvePrivateImageReference({ ...options, sourcePath, src });
    if (rewritten) node.properties.src = rewritten;
  }

  // Astro runs user Rehype plugins before its final rehype-raw pass. HTML
  // authored directly in Markdown is therefore still a `raw` node here.
  if (node.type === 'raw' && typeof node.value === 'string') {
    node.value = node.value.replace(/\bsrc=(['"])([^'"]+)\1/g, (attribute, quote, src) => {
      const rewritten = resolvePrivateImageReference({ ...options, sourcePath, src });
      return rewritten ? `src=${quote}${rewritten}${quote}` : attribute;
    });
  }

  if (Array.isArray(node.children)) {
    for (const child of node.children) rewriteImages(child, options, sourcePath);
  }
}

export function rehypePrivateImages(options = {}) {
  return (tree, file) => {
    if (!options.enabled) return;
    rewriteImages(tree, options, file?.path);
  };
}
