---
name: blog-deploy
description: 把 junjieit/blog 部署到 Vercel 或排查构建失败时使用；覆盖 vercel.json 的 Chromium 依赖安装、Mermaid 预渲染回退、访问统计和备案信息要求。
---

# 部署到 Vercel

仓库为 Astro 纯静态输出（`output: 'static'`，`build.format: 'directory'`），Vercel 会自动识别框架、执行构建并发布 `dist/`。

## 部署步骤

1. 推送到 `git@github.com:junjieit/blog.git` 的 `main` 分支。
2. Vercel 导入仓库，构建设置保持默认，无需改 Build Command 和 Output Directory。
3. 部署完成后在 Analytics 页面点 `Enable`，否则 `/_vercel/insights/script.js` 不会返回数据。

## vercel.json 的作用

Vercel 构建镜像基于 Amazon Linux 2023，没有预装 Chrome，但需要它把 Mermaid 渲染成 SVG，所以 `installCommand` 先补系统库再装 Playwright 的 Chromium：

```bash
dnf install -y libXdamage libXext libdrm libxkbcommon nss libgbm at-spi2-core \
  && npm ci \
  && npx playwright install chromium
```

`astro.config.mjs` 会依次查找 `CHROME_PATH`、常见系统路径、Playwright 自带的 Chromium；都找不到时打印告警并回退成代码块，不会让构建失败。

## 排查

- 日志出现 `[blog] 未找到 Chrome/Chromium`：Chromium 没装好，Mermaid 输出的是代码块。
- 日志出现 `dnf: command not found`：构建环境不是 Vercel 的 Amazon Linux 镜像，删除 `vercel.json` 并改用 `CHROME_PATH` 指定浏览器。
- 想确认渲染结果：`grep -c 'mermaid-' "dist/article/DNS 解析优化/index.html"`。

## 不要动的部分

- 页脚备案号 `粤ICP备16099767号` 必须保留，并继续链接到 `https://beian.miit.gov.cn/`。
- `astro.config.mjs` 的 `site` 未设置，绑定域名后再补，用于 canonical 和 og:url。
- 访问统计使用 Vercel Web Analytics 官方 Astro 组件，不要换成第三方统计脚本。
