/** Public Markdown discovery for article routes and metadata. */

export interface MarkdownFrontmatter {
  title: string;
  date: string;
  category?: string[];
  alsoCategories?: string[][];
  tags?: string[];
  description?: string;
  readingTime?: string;
  aiModel?: string;
  contentType?: string;
  autoNumberHeadings?: boolean;
  source?: unknown;
  reviewed?: boolean | number;
  pinned?: boolean;
  star?: boolean;
  comments?: boolean;
}

export interface MarkdownModule {
  default: unknown;
  frontmatter: MarkdownFrontmatter;
  getHeadings?: () => { depth: number; slug: string; text: string }[];
}

export interface MarkdownEntry {
  slug: string;
  path: string;
  module: MarkdownModule;
}

const modules = import.meta.glob<MarkdownModule>(
  '../pages/articles/_md/**/*.md',
  { eager: true },
);

export const markdownEntries: MarkdownEntry[] = Object.entries(modules)
  .map(([path, module]) => ({
    path,
    slug: path.replace('../pages/articles/_md/', '').replace(/\.md$/, ''),
    module,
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
