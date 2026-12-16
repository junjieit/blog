import { getCollection, type CollectionEntry } from 'astro:content'
import { toDateString } from './date'

export type Post = CollectionEntry<'posts'>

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
