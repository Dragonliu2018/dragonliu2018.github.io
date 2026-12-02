/**
 * 文章徽章统一派生层
 *
 * 首页卡片与文章详情页共享同一套徽章逻辑：分类色、origin 状态、featured。
 * 此前 BADGE_PALETTE / catColorMap / badgeStyle / 状态派生在 index.astro 与 ArticleLayout.astro
 * 各存一份副本，容易漂移；本模块收口为单一来源。
 *
 * CSS 尺寸（首页 10.5px / 详情页 11px）仍由各页作用域决定，不在此处。
 */
import type { ArticleOrigin } from './articles';

// ── 内容类型徽章调色板：一色一标签 ──────────────────────────────────
// 12 个标签是站点语料的封闭集合（frontmatter contentType），每个专属一色，
// 颜色真正编码信息。新类型追加到尾部即可（缺失降级首色）。
export const BADGE_PALETTE = [
  { text: '#58a6ff', bg: 'rgba(88,166,255,.12)',  border: 'rgba(88,166,255,.30)'  },  // CodeWiki      蓝
  { text: '#bc8cff', bg: 'rgba(188,140,255,.12)', border: 'rgba(188,140,255,.30)' },  // Papers        紫
  { text: '#7aa2f7', bg: 'rgba(122,162,247,.12)', border: 'rgba(122,162,247,.30)' },  // Docs          蓝灰
  { text: '#d2a8ff', bg: 'rgba(210,168,255,.12)', border: 'rgba(210,168,255,.30)' },  // Contributions 淡紫
  { text: '#89ddff', bg: 'rgba(137,221,255,.12)', border: 'rgba(137,221,255,.30)' },  // Official      天蓝
  { text: '#f7768e', bg: 'rgba(247,118,142,.12)', border: 'rgba(247,118,142,.30)' },  // PRs           玫红
  { text: '#9ece6a', bg: 'rgba(158,206,106,.12)', border: 'rgba(158,206,106,.30)' },  // Blogs         橄榄绿
  { text: '#e0af68', bg: 'rgba(224,175,104,.12)', border: 'rgba(224,175,104,.30)' },  // Notes         沙金
  { text: '#bb9af7', bg: 'rgba(187,154,247,.12)', border: 'rgba(187,154,247,.30)' },  // Informal      兰紫
  { text: '#7dcfff', bg: 'rgba(125,207,255,.12)', border: 'rgba(125,207,255,.30)' },  // Reading       浅蓝
  { text: '#ff9e64', bg: 'rgba(255,158,100,.12)', border: 'rgba(255,158,100,.30)' },  // Meetups       橙
  { text: '#818cf8', bg: 'rgba(129,140,248,.12)', border: 'rgba(129,140,248,.30)' },  // Interview     靛蓝
] as const;

/** 内容类型标签 → 专属色（顺序即 BADGE_PALETTE 下标） */
const CONTENT_TYPES = ['CodeWiki', 'Papers', 'Docs', 'Contributions', 'Official', 'PRs', 'Blogs', 'Notes', 'Informal', 'Reading', 'Meetups', 'Interview'] as const;

const typeColorMap = new Map<string, (typeof BADGE_PALETTE)[number]>(
  CONTENT_TYPES.map((label, i) => [label, BADGE_PALETTE[i]])
);

/** 内容类型徽章的 inline style（一色一标签；未知类型降级首色） */
export function badgeStyle(label: string): string {
  const col = typeColorMap.get(label) ?? BADGE_PALETTE[0];
  return `color:${col.text};background:${col.bg};border:1px solid ${col.border};`;
}


// ── 徽章状态派生 ────────────────────────────────────────────────────
export interface BadgeState {
  featured:     boolean;         // frontmatter featured：精选文章
  contentType?: string;         // 内容类型徽章标签（frontmatter 显式声明；空/缺省不渲染）
  catStyle:     string;         // 内容类型徽章 inline style
  originState:  ArticleOrigin;
  originLabel:  string;
  originTitle:  string;
}

const ORIGIN_META: Record<ArticleOrigin, { label: string; title: string }> = {
  original:    { label: '原创', title: '原创内容' },
  repost:      { label: '转载', title: '转载自其他来源' },
  translation: { label: '翻译', title: '翻译自其他语言内容' },
};

/**
 * 从文章片段派生全部徽章状态。首页（Article）与详情页（frontmatter）入参字段不同，
 * 用最小交集接口适配两处，避免把整个 Article/frontmatter 类型耦合进来。
 */
export function deriveBadges(input: {
  featured?:    boolean;
  contentType?: string;
  origin?:      ArticleOrigin;
}): BadgeState {
  const contentType = input.contentType || '';
  const originState = input.origin ?? 'original';
  const origin = ORIGIN_META[originState];
  return {
    featured:     !!input.featured,
    contentType,
    catStyle:     badgeStyle(contentType),
    originState,
    originLabel:  origin.label,
    originTitle:  origin.title,
  };
}
