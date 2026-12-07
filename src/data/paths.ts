/**
 * Path encoding for in-site article/category URLs.
 *
 * Keep `+` literal in path segments so category and article links resolve
 * consistently in Astro's local router and GitHub Pages.
 */

export function encodePathSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/%2B/gi, '+');
}

export function encodeArticleSlug(slug: string): string {
  return slug.split('/').map(encodePathSegment).join('/');
}

/** Match the filesystem and URL segments used by category pages. */
export function categoryDirectory(category: string[]): string {
  return category.map(segment => segment.replace(/\//g, '-')).join('/');
}
