/** Public Markdown discovery for article routes and validated metadata. */

import { parseArticleFrontmatter, type ArticleFrontmatter } from './article-schema';

export interface MarkdownHeading {
  depth: number;
  slug: string;
  text: string;
}

export interface MarkdownModule {
  default: unknown;
  frontmatter: ArticleFrontmatter;
  getHeadings?: () => MarkdownHeading[];
}

interface RawMarkdownModule extends Omit<MarkdownModule, 'frontmatter'> {
  frontmatter: unknown;
}

export interface MarkdownEntry {
  slug: string;
  path: string;
  module: MarkdownModule;
}

const modules = import.meta.glob<RawMarkdownModule>(
  '../content/articles/**/*.md',
  { eager: true },
);

export const markdownEntries: MarkdownEntry[] = Object.entries(modules).map(([path, module]) => ({
  path,
  slug: path.replace('../content/articles/', '').replace(/\.md$/, ''),
  module: {
    ...module,
    frontmatter: parseArticleFrontmatter(module.frontmatter, path),
  },
}));

export const markdownEntryBySlug = new Map<string, MarkdownEntry>();
for (const entry of markdownEntries) {
  const previous = markdownEntryBySlug.get(entry.slug);
  if (previous) {
    throw new Error(
      `Duplicate article slug ${entry.slug}: ${previous.path} and ${entry.path}.`,
    );
  }
  markdownEntryBySlug.set(entry.slug, entry);
}
