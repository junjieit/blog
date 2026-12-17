# JunJie 博客

基于 Astro + Tailwind CSS 的静态博客。文章以 Markdown 维护，构建输出静态 HTML + CSS；全站只接入约 2.7KB 的 Vercel Web Analytics 内联脚本，文章页另含约 1.7KB 原生内联脚本用于目录滚动高亮和返回上一页，没有任何框架运行时。

## 环境要求

- Node.js >= 22.23（Astro 7 要求）
- 构建 Mermaid 示意图需要本机 Chrome/Chromium

## 开发

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # 输出到 dist/
npm run preview  # 本地预览构建产物
npm run check    # Astro / TypeScript 类型检查
```

## 目录结构

```text
posts/publish/          # 文章 Markdown（内容集合的数据源）
skills/<name>/SKILL.md  # Agent Skills（同时作为文章展示）
public/favicon.ico
src/
  content.config.ts     # 内容集合 schema
  components/           # Header / Toc / PostList / InstallCommand
  layouts/Layout.astro  # 全站 HTML 骨架
  pages/
    index.astro         # 首页，按年份分组
    article/[id].astro  # 文章详情 + 目录
    category/[id].astro # 分类页
    tags/index.astro    # 标签汇总
    tag/[id].astro      # 单个标签的文章列表
    404.astro
  styles/global.css     # Tailwind 入口 + 文章排版
  utils/                # 日期、文章查询辅助函数
```

## 写文章

在 `posts/publish/` 下新建 `文件名.md`，文件名即文章 URL（`/article/文件名`）：

```markdown
---
title: 文章标题
date: 2024-01-01 12:00:00
tags: [React, 性能]
categories: React
---

## 正文
```

- `title`、`date`、`categories` 必填，`tags` 可选（字符串或数组）；大小写不敏感，`react` 和 `React` 会合并成同一个标签。
- 代码块使用小写语言名（`js`、`ts`、`bash` 等）即可高亮；`JavaScript`、`Bash` 等大写写法也可识别。
- 示意图使用 `mermaid` 代码块，构建时会自动预渲染为内联 SVG。

## Skills

仓库同时是一个 [skills.sh](https://skills.sh) 的 Skill 源，遵循 Agent Skills 规范：每个 Skill 一个目录，入口是 `SKILL.md`。

```text
skills/
  embedded-webview/SKILL.md
  flutter-performance/SKILL.md
  verify-review-findings/SKILL.md
```

```bash
# 安装全部
npx skills add junjieit/blog

# 只装一个
npx skills add junjieit/blog --skill flutter-performance
```

- `SKILL.md` 的 frontmatter 必须包含 `name`、`description` 和 `date`（用于列表排序），`tags`、`categories` 可选；正文从 `##` 开始。
- 目录内可以带 `scripts/`、`references/` 等辅助文件，Agent 可以直接使用，网站也会一并展示。
- 构建时读取 `skills/*/SKILL.md`，按普通文章生成 `/article/<name>` 页面，标题取正文一级标题，描述取 frontmatter 的 `description`。
- Skill 与文章一起按日期排列在首页，不单独分组；每个 Skill 自动带一个 `skill` 标签，访问 `/tag/skill` 可以找到全部 Skill。
- 安装命令由构建时根据 `name` 生成，不需要写进 `SKILL.md`：打开 Skill 文章时，正文顶部会显示终端样式的 `npx skills add junjieit/blog --skill <name>`，带复制按钮。
- Skill 目录下的其他文本文件会生成 `/skill/<name>/<文件路径>` 页面：Markdown 按文章排版，脚本按语言高亮并带复制按钮；Skill 文章底部会列出全部文件及大小。
- 新增 Skill 只需新建目录和 `SKILL.md`，不需要改页面代码。

## 功能与实现

- 首页与分类页共用文章列表组件，按年份分组、按日期倒序排列。
- 正文支持 GFM 表格、Shiki 语法高亮；每个标题带悬停显示的锚点链接，触屏设备常显。
- 文章底部展示标签，标签汇总页 `/tags` 按文章数排序；每篇文章会按共享标签推荐最多 3 篇相关文章。
- 目录在构建时生成，文章页用原生 JS 随滚动高亮当前章节。
- 文章页返回按钮：来源为本站时回到上一页，直接打开文章时回到首页。
- Mermaid 由 `rehype-mermaid` 在构建期调用 Chrome 渲染为内联 SVG；检测不到浏览器时自动回退为普通代码块，不中断构建。
- 移动端菜单、波浪头图动画均为纯 CSS；深色模式跟随系统 `prefers-color-scheme`。
- 访问统计使用 Vercel Web Analytics 官方 Astro 组件（`<Analytics />`）：同源、无 cookie；需在 Vercel 项目的 Analytics 页面启用后生效，Hobby 计划每月 5 万事件免费，超出仅暂停采集。

## 部署

`npm run build` 后将 `dist/` 部署到任意静态托管即可。

- 仓库根目录的 `vercel.json` 只为 Mermaid 预渲染服务：Vercel 构建镜像没有 Chrome，安装阶段会先用 `dnf` 补齐 Chromium 依赖的系统库，再由 Playwright 下载 Chromium。Vercel 会自动识别 Astro 并发布 `dist/`，其余构建设置保持默认即可。
- 部署完成后在 Vercel 控制台进入 `Analytics` → 选择项目 → `Enable`，统计脚本才会真正返回数据。
- 本地构建优先使用系统 Chrome，不受 `vercel.json` 影响。
- 若 Vercel 构建日志出现 `[blog] 未找到 Chrome/Chromium`，说明浏览器未就绪，Mermaid 会退化为普通代码块。
- 站点地址在 `astro.config.mjs` 的 `site` 中配置（当前 `https://junjiewang.top`），canonical、og:url、OG 图和 JSON-LD 都基于它生成。
- 构建会生成 `sitemap-index.xml`、`robots.txt`（含 Sitemap 行）和 `rss.xml`；换域名时同步修改 `site` 即可。
- 若 Chrome/Chromium 不在常见路径，可通过 `CHROME_PATH=/path/to/chrome npm run build` 指定。
