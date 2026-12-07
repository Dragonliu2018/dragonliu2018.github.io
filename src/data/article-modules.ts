/** Public Markdown discovery for article routes and validated metadata. */

import { parseArticleFrontmatter, type ArticleFrontmatter } from './article-schema';
import { categoryDirectory } from './paths';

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

export const markdownEntries: MarkdownEntry[] = Object.entries(modules).map(([path, module]) => {
  const slug = path.replace('../content/articles/', '').replace(/\.md$/, '');
  const frontmatter = parseArticleFrontmatter(module.frontmatter, path);
  const directory = slug.split('/').slice(0, -1).join('/');
  const expectedDirectory = categoryDirectory(frontmatter.category);
  const matchesCategory = expectedDirectory
    ? directory === expectedDirectory || directory.startsWith(`${expectedDirectory}/`)
    : directory === '';
  if (!matchesCategory) {
    throw new Error(`Article directory must match category [${frontmatter.category.join(', ')}]: ${path}`);
  }
  return { path, slug, module: { ...module, frontmatter } };
});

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
