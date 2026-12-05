import { z } from 'zod';

export const prTypeSchema = z.enum(['feat', 'perf', 'enhancement', 'fix', 'refactor']);
export const articleOriginSchema = z.enum(['original', 'repost', 'translation']);

export const articleSourceSchema = z.object({
  project: z.string().trim().min(1),
  type: z.string().trim().min(1),
  id: z.string().trim().min(1).optional(),
  url: z.url().optional(),
  prType: prTypeSchema.optional(),
}).strict();

export const articleFrontmatterSchema = z.object({
  title: z.string().trim().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}(?:T.*)?$/, 'Expected YYYY-MM-DD or an ISO timestamp'),
  category: z.array(z.string().trim().min(1)).default([]),
  tags: z.array(z.string().trim().min(1)).default([]),
  description: z.string().default(''),
  readingTime: z.string().trim().min(1).optional(),
  aiModel: z.string().trim().min(1).optional(),
  contentType: z.string().trim().min(1).optional(),
  autoNumberHeadings: z.boolean().optional(),
  source: articleSourceSchema.optional(),
  origin: articleOriginSchema.default('original'),
  featured: z.boolean().default(false),
  comments: z.boolean().optional(),
}).strict();

export type PrType = z.infer<typeof prTypeSchema>;
export type ArticleOrigin = z.infer<typeof articleOriginSchema>;
export type ArticleSource = z.infer<typeof articleSourceSchema>;
export type ArticleFrontmatter = z.infer<typeof articleFrontmatterSchema>;

export function parseArticleFrontmatter(value: unknown, path: string): ArticleFrontmatter {
  const result = articleFrontmatterSchema.safeParse(value);
  if (result.success) return result.data;

  throw new Error(`Invalid article frontmatter in ${path}:\n${z.prettifyError(result.error)}`);
}
