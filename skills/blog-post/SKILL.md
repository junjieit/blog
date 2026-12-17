---
name: blog-post
description: 在 junjieit/blog 仓库新增或修改文章时使用；包含 frontmatter 规则、文件名与 URL 约定、分类标签、Mermaid 与图片处理，以及构建校验步骤。
---

# 写一篇博客文章

本仓库是 Astro 静态博客，文章源文件在 `posts/publish/`，构建产物在 `dist/`。

## 何时使用

- 用户要求新增、修改、重命名或校对文章。
- 需要确认 frontmatter 字段、分类归属、日期格式，或把 Markdown 里的图换成 Mermaid。

## 步骤

1. 在 `posts/publish/` 下新建 `<文件名>.md`。文件名即 URL：`/article/<文件名>`，允许中文和空格（会被 URL 编码），尽量简短。
2. 写入 frontmatter，`title`、`date`、`categories` 必填：

   ```yaml
   ---
   title: 文章标题
   date: 2026-12-17 10:30:00
   categories: React
   tags: [React, 性能]
   ---
   ```

3. 正文直接从 `##` 开始，不要再写一级标题，页面标题由 frontmatter 提供。
4. 新分类会自动出现在导航里；优先复用已有分类：`JAVASCRIPT`、`React`、`TypeScript`、`渲染优化`、`运维`。
5. 代码块使用小写语言名（`js`、`ts`、`bash`、`nginx`），`JavaScript`、`Bash` 等大写写法也能识别。
6. 示意图使用 `mermaid` 代码块，构建时由 Chrome 预渲染成内联 SVG。
7. 图片放在 `public/mdImgs/`，正文用绝对路径引用，例如 `![说明](/mdImgs/example.png)`；引用前先用 `ls public/mdImgs/` 确认文件存在。

## 校验

```bash
npm run check
npm run build
npx prettier --check .
```

- 构建日志应输出 `23 page(s) built` 这样的页数，新增文章后页数会加一。
- 确认 Mermaid 已渲染：`grep -c 'mermaid-' "dist/article/<文件名>/index.html"` 返回值大于 0。
- 若日志出现 `[blog] 未找到 Chrome/Chromium`，说明本机没有浏览器，Mermaid 会退化成代码块，需先安装 Chrome 或用 `CHROME_PATH` 指定路径。

## 注意

- 不要修改 `posts/publish/` 之外的文案去“顺手修”，只改用户指定的文章。
- 提交信息用中文一句话概括，例如 `新增 xxx 文章`。
