import type { CollectionEntry } from 'astro:content'

export type Skill = CollectionEntry<'skills'>

export const SKILLS_REPO = 'junjieit/blog'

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
