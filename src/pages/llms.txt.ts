import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { toDateString } from '../utils/date'
import { getPostUrl } from '../utils/posts'
import { getExcerpt, SITE_NAME } from '../utils/seo'
import { getSkillTitle } from '../utils/skills'

const DESCRIPTION =
  '前端与渲染优化笔记，以及可直接安装的 Agent Skills（Flutter 性能、WebView、CLI 调试、代码审查）。'

export const GET: APIRoute = async ({ site }) => {
  const base = site ?? new URL('https://junjiewang.top')
  const [posts, skills] = await Promise.all([getCollection('posts'), getCollection('skills')])
  const url = (path: string) => new URL(path, base).href

  const skillLines = skills
    .map((skill) => ({ skill, title: getSkillTitle(skill), date: toDateString(skill.data.date) }))
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(
      ({ skill, title }) =>
        `- [${title}](${url(getPostUrl(skill.id))}): ${skill.data.description} 安装：npx skills add junjieit/blog --skill ${skill.data.name}`,
    )

  const postLines = posts
    .map((post) => ({
      post,
      date: toDateString(post.data.date),
      summary: getExcerpt(post.body, 120) || post.data.title,
    }))
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(
      ({ post, date, summary }) =>
        `- [${post.data.title}](${url(getPostUrl(post.id))})（${date}）：${summary}`,
    )

  const lines = [
    `# ${SITE_NAME} 的博客`,
    '',
    `> ${DESCRIPTION}`,
    '',
    '## Agent Skills',
    '',
    '每个 Skill 是一个目录，入口为 SKILL.md，遵循 Agent Skills 规范，可用 npx skills 安装。',
    '',
    ...skillLines,
    '',
    '## 文章',
    '',
    ...postLines,
    '',
  ]

  return new Response(`${lines.join('\n')}`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}
