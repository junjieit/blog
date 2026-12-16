# JunJie 博客

基于 Astro + Tailwind CSS 的静态博客。文章以 Markdown 维护，构建输出静态 HTML + CSS；仅文章页包含约 1.7KB 原生内联脚本，用于目录滚动高亮和返回上一页，没有任何框架运行时。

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
public/favicon.ico
src/
  content.config.ts     # 内容集合 schema
  components/           # Header / Toc / PostList
  layouts/Layout.astro  # 全站 HTML 骨架
  pages/
    index.astro         # 首页，按年份分组
    article/[id].astro  # 文章详情 + 目录
    category/[id].astro # 分类页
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

- `title`、`date`、`categories` 必填，`tags` 可选（字符串或数组）。
- 代码块使用小写语言名（`js`、`ts`、`bash` 等）即可高亮；`JavaScript`、`Bash` 等大写写法也可识别。
- 示意图使用 `mermaid` 代码块，构建时会自动预渲染为内联 SVG。

## 功能与实现

- 首页与分类页共用文章列表组件，按年份分组、按日期倒序排列。
- 正文支持 GFM 表格、Shiki 语法高亮；每个标题带悬停显示的锚点链接，触屏设备常显。
- 目录在构建时生成，文章页用原生 JS 随滚动高亮当前章节。
- 文章页返回按钮：来源为本站时回到上一页，直接打开文章时回到首页。
- Mermaid 由 `rehype-mermaid` 在构建期调用 Chrome 渲染为内联 SVG；检测不到浏览器时自动回退为普通代码块，不中断构建。
- 移动端菜单、波浪头图动画均为纯 CSS；深色模式跟随系统 `prefers-color-scheme`。
- 页面不包含第三方统计脚本；如需统计，建议在服务器日志层处理（如 GoAccess）。
- 页脚展示 ICP 备案号（粤ICP备16099767号），并链接至工信部备案系统。

## 部署

`npm run build` 后将 `dist/` 部署到任意静态托管即可。

- 若需要 canonical / og:url，在 `astro.config.mjs` 中设置 `site: 'https://你的域名'`。
- 若 Chrome/Chromium 不在常见路径，可通过 `CHROME_PATH=/path/to/chrome npm run build` 指定。
