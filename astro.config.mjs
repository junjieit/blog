import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { defineConfig } from 'astro/config'
import sitemap from '@astrojs/sitemap'
import rehypeAutolinkHeadings from 'rehype-autolink-headings'
import rehypeSlug from 'rehype-slug'
import rehypeMermaid from 'rehype-mermaid'
import tailwindcss from '@tailwindcss/vite'

const chromeCandidates = [
  process.env.CHROME_PATH,
  '/run/current-system/sw/bin/google-chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean)

const require = createRequire(import.meta.url)

function resolveExecutablePath() {
  const systemPath = chromeCandidates.find((candidate) => existsSync(candidate))
  if (systemPath) return systemPath

  // Playwright 自带的 Chromium，用于没有系统 Chrome 的构建环境（如 Vercel）
  try {
    const { chromium } = require('playwright')
    const bundledPath = chromium.executablePath()
    if (existsSync(bundledPath)) return bundledPath
  } catch {}

  return undefined
}

const executablePath = resolveExecutablePath()

if (!executablePath) {
  console.warn('[blog] 未找到 Chrome/Chromium，Mermaid 代码块将输出为普通代码块（不会中断构建）。')
}

const headingLinkIcon = {
  type: 'element',
  tagName: 'svg',
  properties: {
    viewBox: '0 0 16 16',
    width: 16,
    height: 16,
    fill: 'currentColor',
    ariaHidden: 'true',
  },
  children: [
    {
      type: 'element',
      tagName: 'path',
      properties: {
        fillRule: 'evenodd',
        d: 'M4 9h1v1H4c-1.5 0-3-1.69-3-3.5S2.55 3 4 3h4c1.45 0 3 1.69 3 3.5 0 1.41-.91 2.72-2 3.25V8.59c.58-.45 1-1.27 1-2.09C10 5.22 8.98 4 8 4H4c-.98 0-2 1.22-2 2.5S3 9 4 9zm9-3h-1v1h1c1 0 2 1.22 2 2.5S13.98 12 13 12H9c-.98 0-2-1.22-2-2.5 0-.83.42-1.64 1-2.09V6.25c-1.09.53-2 1.84-2 3.25C6 11.31 7.55 13 9 13h4c1.45 0 3-1.69 3-3.5S14.5 6 13 6z',
      },
      children: [],
    },
  ],
}

const autolinkHeadings = [
  rehypeAutolinkHeadings,
  {
    behavior: 'append',
    properties: {
      className: ['heading-anchor'],
      ariaLabel: '复制本节链接',
    },
    content: headingLinkIcon,
  },
]

function rehypeMermaidSafe(options) {
  const transformer = rehypeMermaid(options)
  return async (tree, file) => {
    try {
      await transformer(tree, file)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      file.message(`Mermaid 预渲染失败，已回退为代码块：${reason}`)
    }
  }
}

// 文章标题来自 frontmatter / Header，正文里的首个一级标题不再重复输出
function remarkStripLeadingHeading() {
  return (tree) => {
    const first = tree.children.find((node) => node.type !== 'yaml')
    if (first && first.type === 'heading' && first.depth === 1) {
      tree.children.splice(tree.children.indexOf(first), 1)
    }
  }
}

export default defineConfig({
  site: 'https://junjiewang.top',
  integrations: [sitemap()],
  output: 'static',
  trailingSlash: 'always',
  build: {
    format: 'directory',
    inlineStylesheets: 'always',
  },
  markdown: {
    remarkPlugins: [remarkStripLeadingHeading],
    syntaxHighlight: {
      type: 'shiki',
      excludeLangs: ['mermaid'],
    },
    shikiConfig: {
      theme: 'github-dark',
      langAlias: {
        JavaScript: 'javascript',
        Javascript: 'javascript',
        TypeScript: 'typescript',
        Bash: 'bash',
        Nginx: 'nginx',
        JSON: 'json',
        XML: 'xml',
      },
    },
    rehypePlugins: [
      rehypeSlug,
      autolinkHeadings,
      ...(executablePath
        ? [
            [
              rehypeMermaidSafe,
              {
                strategy: 'inline-svg',
                launchOptions: { executablePath },
                mermaidConfig: {
                  theme: 'neutral',
                  fontFamily: 'system-ui, sans-serif',
                },
                errorFallback: (element) => element,
              },
            ],
          ]
        : []),
    ],
  },
  vite: {
    plugins: [tailwindcss()],
  },
})
