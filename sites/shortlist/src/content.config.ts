import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";
// One Markdown file per guide. `reel` links a guide to the reel topic it came from (e.g. "T-123").
const guides = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/guides" }),
  schema: z.object({
    title: z.string(), description: z.string(), topic: z.string(), lesson: z.string(),
    takeaways: z.array(z.string()), updated: z.coerce.date(), reel: z.string().optional(),
  }),
});
export const collections = { guides };
