import rss from '@astrojs/rss'
import { getCollection } from 'astro:content'
import type { APIRoute } from 'astro'
import { toDateString } from '../utils/date'
import { getPostUrl } from '../utils/posts'
import { getExcerpt, SITE_NAME } from '../utils/seo'
import { getSkillTitle } from '../utils/skills'

export const GET: APIRoute = async (context) => {
  const [posts, skills] = await Promise.all([getCollection('posts'), getCollection('skills')])

  const items = [
    ...posts.map((post) => ({
      title: post.data.title,
      date: toDateString(post.data.date),
      link: getPostUrl(post.id),
      description: getExcerpt(post.body),
    })),
    ...skills.map((skill) => ({
      title: getSkillTitle(skill),
      date: toDateString(skill.data.date),
      link: getPostUrl(skill.id),
      description: skill.data.description,
    })),
  ]
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'zh-CN'))
    .slice(0, 30)

  return rss({
    title: `${SITE_NAME} 的博客`,
    description: '前端与渲染优化笔记，以及可直接安装的 Agent Skills。',
    site: context.site!,
    items: items.map((item) => ({
      title: item.title,
      link: item.link,
      description: item.description,
      pubDate: new Date(`${item.date}T00:00:00+08:00`),
    })),
    customData: '<language>zh-CN</language>',
  })
}
