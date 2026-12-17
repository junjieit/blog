import { toDateString } from './date'

export const SITE_NAME = 'JunJie'
export const SITE_LANGUAGE = 'zh-CN'
export const SITE_AUTHOR = {
  '@type': 'Person',
  name: SITE_NAME,
  sameAs: ['https://github.com/junjieit'],
}

export function absoluteUrl(pathname: string, site?: URL): string {
  if (/^https?:\/\//i.test(pathname)) return pathname
  if (!site) return pathname
  return new URL(pathname, site).href
}

export function toIsoDate(value: string | Date): string {
  const day = toDateString(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T00:00:00+08:00` : day
}

/** 从 Markdown 正文提取纯文本摘要，用作 meta description。 */
export function getExcerpt(markdown: string | undefined, maxLength = 90): string {
  if (!markdown) return ''

  const text = markdown
    .replace(/^\s*---[\s\S]*?---\s*/, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (text.length <= maxLength) return text

  const cut = text.slice(0, maxLength)
  const boundary = Math.max(
    cut.lastIndexOf(' '),
    cut.lastIndexOf('。'),
    cut.lastIndexOf('；'),
    cut.lastIndexOf('，'),
  )
  const head = boundary > maxLength * 0.5 ? cut.slice(0, boundary) : cut
  return `${head.replace(/[，、；：,;:\s]+$/, '')}…`
}

interface WebsiteJsonLdOptions {
  site?: URL
  description: string
}

export function buildWebsiteJsonLd({ site, description }: WebsiteJsonLdOptions) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: site ? new URL('/', site).href : undefined,
    description,
    inLanguage: SITE_LANGUAGE,
    author: SITE_AUTHOR,
  }
}

interface ArticleJsonLdOptions {
  site?: URL
  title: string
  description: string
  url: string
  date: string | Date
  tags?: string[]
}

export function buildArticleJsonLd({ site, title, description, url, date, tags }: ArticleJsonLdOptions) {
  const published = toIsoDate(date)
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: title,
    description,
    datePublished: published,
    dateModified: published,
    inLanguage: SITE_LANGUAGE,
    mainEntityOfPage: absoluteUrl(url, site),
    author: SITE_AUTHOR,
    publisher: { '@type': 'Person', name: SITE_NAME },
    keywords: tags?.length ? tags.join(',') : undefined,
  }
}
