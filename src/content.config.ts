import { defineCollection } from 'astro:content'
import { z } from 'astro/zod'
import { glob } from 'astro/loaders'

const posts = defineCollection({
  loader: glob({
    pattern: '**/*.md',
    base: './posts/publish',
    generateId: ({ entry }) => entry.replace(/\.md$/, ''),
  }),
  schema: z.object({
    title: z.string(),
    date: z.union([z.string(), z.date()]),
    tags: z.union([z.string(), z.array(z.string())]).optional(),
    categories: z.string(),
  }),
})

export const collections = { posts }
