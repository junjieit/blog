import { getCollection, type CollectionEntry } from 'astro:content'
import { toDateString } from './date'
import { getSkillTags, getSkillTitle, type Skill } from './skills'

export type Post = CollectionEntry<'posts'>

export interface PostSummary {
  id: string
  title: string
  date?: string | Date
  href: string
}

export interface Entry extends PostSummary {
  date: string | Date
  kind: 'post' | 'skill'
  tags: string[]
  category?: string
}

interface TagGroup {
  key: string
  count: number
  entries: Entry[]
  names: Map<string, number>
}

export interface TagInfo {
  key: string
  name: string
  count: number
  entries: Entry[]
}

export function sortPosts(posts: Post[]): Post[] {
  return [...posts].sort((a, b) =>
    toDateString(b.data.date).localeCompare(toDateString(a.data.date)),
  )
}

export function sortEntries<T extends { date: string | Date; title: string }>(entries: T[]): T[] {
  return [...entries].sort(
    (a, b) =>
      toDateString(b.date).localeCompare(toDateString(a.date)) ||
      a.title.localeCompare(b.title, 'zh-CN'),
  )
}

export async function getSortedPosts(category?: string): Promise<Post[]> {
  const posts = await getCollection('posts')
  const filtered = category ? posts.filter((post) => post.data.categories === category) : posts
  return sortPosts(filtered)
}

export function getPostUrl(id: string): string {
  return `/article/${encodeURIComponent(id)}/`
}

export function getCategoryUrl(category: string): string {
  return `/category/${encodeURIComponent(category)}/`
}

export function toPostSummary(post: Post): PostSummary {
  return {
    id: post.id,
    title: post.data.title,
    date: post.data.date,
    href: getPostUrl(post.id),
  }
}

export function getPostTags(post: Post): string[] {
  const { tags } = post.data
  if (!tags) return []
  const list = Array.isArray(tags) ? tags : [tags]
  return list.map((tag) => tag.trim()).filter(Boolean)
}

export function getTagUrl(tag: string): string {
  return `/tag/${encodeURIComponent(tag.trim().toLowerCase())}/`
}

function postToEntry(post: Post): Entry {
  return {
    id: post.id,
    title: post.data.title,
    date: post.data.date,
    href: getPostUrl(post.id),
    kind: 'post',
    tags: getPostTags(post),
    category: post.data.categories,
  }
}

function skillToEntry(skill: Skill): Entry {
  return {
    id: skill.id,
    title: getSkillTitle(skill),
    date: skill.data.date,
    href: getPostUrl(skill.id),
    kind: 'skill',
    tags: getSkillTags(skill),
    category: skill.data.categories,
  }
}

/** 文章和 Skill 放在一起，按日期倒序。 */
export async function getAllEntries(): Promise<Entry[]> {
  const [posts, skills] = await Promise.all([getCollection('posts'), getCollection('skills')])
  return sortEntries([...posts.map(postToEntry), ...skills.map(skillToEntry)])
}

export async function getCategoryList(): Promise<string[]> {
  const entries = await getAllEntries()
  const categories = entries
    .map((entry) => entry.category)
    .filter((category): category is string => Boolean(category))
  return [...new Set(categories)].sort()
}

export async function getTagIndex(): Promise<TagInfo[]> {
  const entries = await getAllEntries()
  const groups = new Map<string, TagGroup>()

  for (const entry of entries) {
    for (const tag of new Set(entry.tags)) {
      const key = tag.toLowerCase()
      const group = groups.get(key) ?? {
        key,
        count: 0,
        entries: [],
        names: new Map<string, number>(),
      }
      group.count += 1
      group.entries.push(entry)
      group.names.set(tag, (group.names.get(tag) ?? 0) + 1)
      groups.set(key, group)
    }
  }

  return [...groups.values()]
    .map((group) => ({
      key: group.key,
      name: [...group.names.entries()].sort((a, b) => b[1] - a[1])[0][0],
      count: group.count,
      entries: sortEntries(group.entries),
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
}

export async function getRelatedPosts(post: Post, limit = 3): Promise<Post[]> {
  const tags = new Set(getPostTags(post).map((tag) => tag.toLowerCase()))
  if (tags.size === 0) return []

  const posts = await getCollection('posts')
  return posts
    .filter((candidate) => candidate.id !== post.id)
    .map((candidate) => ({
      post: candidate,
      score: getPostTags(candidate).filter((tag) => tags.has(tag.toLowerCase())).length,
    }))
    .filter(({ score }) => score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        toDateString(b.post.data.date).localeCompare(toDateString(a.post.data.date)),
    )
    .slice(0, limit)
    .map(({ post: match }) => match)
}

export async function getCategoryEntries(category: string): Promise<PostSummary[]> {
  const entries = await getAllEntries()
  return entries.filter((entry) => entry.category === category)
}

export async function getHomeEntries(): Promise<PostSummary[]> {
  const entries = await getAllEntries()
  return entries.map(({ id, title, date, href }) => ({ id, title, date, href }))
}
