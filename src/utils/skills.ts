import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import type { CollectionEntry } from 'astro:content'

export type Skill = CollectionEntry<'skills'>

export const SKILLS_REPO = 'junjieit/blog'
export const SKILLS_DIR = 'skills'
export const SKILL_TAG = 'skill'

const CODE_LANGS: Record<string, string> = {
  '.sh': 'bash',
  '.bash': 'bash',
  '.zsh': 'bash',
  '.py': 'python',
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.jsx': 'jsx',
  '.json': 'json',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.toml': 'toml',
  '.css': 'css',
  '.html': 'html',
  '.txt': 'text',
}

export interface SkillFile {
  /** 相对 Skill 目录的路径，例如 references/measure.md */
  path: string
  name: string
  size: number
  kind: 'markdown' | 'code'
  lang?: string
}

export function getSkillTitle(skill: Skill): string {
  const match = skill.body?.match(/^\s*#\s+([^\r\n]+)/)
  return match ? match[1].trim() : skill.data.name
}

export function getInstallCommand(name: string): string {
  return `npx skills add ${SKILLS_REPO} --skill ${name}`
}

export function getInstallAllCommand(): string {
  return `npx skills add ${SKILLS_REPO}`
}

/** Skill 始终带一个 skill 标签，其余标签来自 frontmatter。 */
export function getSkillTags(skill: Skill): string[] {
  const raw = skill.data.tags
  const extra = raw ? (Array.isArray(raw) ? raw : [raw]) : []
  const seen = new Set<string>()
  return [SKILL_TAG, ...extra.map((tag) => tag.trim())].filter(Boolean).filter((tag) => {
    const key = tag.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

async function walk(dir: string, base = ''): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === '__pycache__') continue
    const relative = base ? `${base}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      files.push(...(await walk(path.join(dir, entry.name), relative)))
    } else if (entry.isFile()) {
      files.push(relative)
    }
  }
  return files
}

/** 列出 Skill 目录下可展示的文本文件（SKILL.md 本身除外）。 */
export async function getSkillFiles(name: string): Promise<SkillFile[]> {
  const root = path.join(SKILLS_DIR, name)
  const paths = await walk(root)
  const files: SkillFile[] = []

  for (const relative of paths) {
    if (relative === 'SKILL.md') continue
    const ext = path.extname(relative).toLowerCase()
    const kind = ext === '.md' ? 'markdown' : ext in CODE_LANGS ? 'code' : undefined
    if (!kind) continue
    if (ext === '.md' && path.basename(relative) === 'SKILL.md') continue

    const { size } = await stat(path.join(root, relative))
    files.push({
      path: relative,
      name: path.basename(relative),
      size,
      kind,
      lang: kind === 'code' ? CODE_LANGS[ext] : undefined,
    })
  }

  return files.sort((a, b) => a.path.localeCompare(b.path))
}

export async function readSkillFile(name: string, filePath: string): Promise<string> {
  return readFile(path.join(SKILLS_DIR, name, filePath), 'utf8')
}

export function getSkillFileUrl(name: string, filePath: string): string {
  const segments = [name, ...filePath.split('/')].map((segment) => encodeURIComponent(segment))
  return `/skill/${segments.join('/')}/`
}

export function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`
  return `${(size / 1024).toFixed(1)} KB`
}
