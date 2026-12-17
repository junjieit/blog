import { getCollection, type CollectionEntry } from 'astro:content'
import { toDateString } from './date'
import { getSkillTitle } from './skills'

export type Post = CollectionEntry<'posts'>

export interface PostSummary {
  id: string
  title: string
  date?: string | Date
  href: string
}

interface TagGroup {
  key: string
  count: number
  posts: Post[]
  names: Map<string, number>
}

export interface TagInfo {
  key: string
  name: string
  count: number
  posts: Post[]
}

export function sortPosts(posts: Post[]): Post[] {
  return [...posts].sort((a, b) =>
    toDateString(b.data.date).localeCompare(toDateString(a.data.date)),
  )
}

export async function getSortedPosts(category?: string): Promise<Post[]> {
  const posts = await getCollection('posts')
  const filtered = category ? posts.filter((post) => post.data.categories === category) : posts
  return sortPosts(filtered)
}

export async function getCategoryList(): Promise<string[]> {
  const posts = await getCollection('posts')
  return [...new Set(posts.map((post) => post.data.categories))].sort()
}

export function getPostUrl(id: string): string {
  return `/article/${encodeURIComponent(id)}`
}

export function getCategoryUrl(category: string): string {
  return `/category/${encodeURIComponent(category)}`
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
  return `/tag/${encodeURIComponent(tag.trim().toLowerCase())}`
}

export async function getTagIndex(): Promise<TagInfo[]> {
  const posts = await getCollection('posts')
  const groups = new Map<string, TagGroup>()

  for (const post of posts) {
    for (const tag of new Set(getPostTags(post))) {
      const key = tag.toLowerCase()
      const group = groups.get(key) ?? {
        key,
        count: 0,
        posts: [],
        names: new Map<string, number>(),
      }
      group.count += 1
      group.posts.push(post)
      group.names.set(tag, (group.names.get(tag) ?? 0) + 1)
      groups.set(key, group)
    }
  }

  return [...groups.values()]
    .map((group) => ({
      key: group.key,
      name: [...group.names.entries()].sort((a, b) => b[1] - a[1])[0][0],
      count: group.count,
      posts: sortPosts(group.posts),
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
  const posts = await getSortedPosts(category)
  return posts.map(toPostSummary)
}

export async function getHomeEntries(): Promise<PostSummary[]> {
  const [posts, skills] = await Promise.all([getCollection('posts'), getCollection('skills')])
  const skillEntries: PostSummary[] = skills
    .map((skill) => ({ id: skill.id, title: getSkillTitle(skill), href: getPostUrl(skill.id) }))
    .sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))

  return [...skillEntries, ...sortPosts(posts).map(toPostSummary)]
}
