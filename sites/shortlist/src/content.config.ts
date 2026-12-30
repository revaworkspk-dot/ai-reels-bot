import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";
// One Markdown file per guide. `reel` links a guide to the reel topic it came from (e.g. "T-123").
const guides = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/guides" }),
  schema: z.object({
    title: z.string(), seo_title: z.string().optional(), description: z.string(), topic: z.string(), lesson: z.string(),
    takeaways: z.array(z.string()).optional(), updated: z.coerce.date(),
    // When the page first went up (true date, never moved). `updated` = when its facts were last checked (decision 225).
    published: z.coerce.date().optional(),
    // Who read and checked it, and when (only after they really did): SITE.people id.
    reviewed_by: z.string().optional(), reviewed: z.coerce.date().optional(), reel: z.string().optional(),
    // The question guides bank item this page came from (decision 314): publishing it again replaces this page.
    bank: z.number().optional(),
    // Questions answered on the page (shown under "Questions" and sent to search engines as FAQPage). Only real, checked answers.
    faqs: z.array(z.object({ q: z.string(), a: z.string() })).optional(),
    // Lead picture (articles made from reels, decision 222): shown under the title, used as og:image and Article image.
    // The reel this guide came from, played on the page (owner, 30 Dec): MP4 + cover on media.reva-works.com, seconds, date.
    video: z.object({ src: z.string(), poster: z.string().optional(), duration: z.coerce.number().optional(), uploaded: z.coerce.date().optional() }).optional(),
    image: z.object({ src: z.string(), alt: z.string(), width: z.number().optional(), height: z.number().optional(),
      caption: z.string().optional(), credit: z.string().optional(), credit_url: z.string().optional() }).optional(),
  }),
});
// One JSON file per page: a list of blocks rendered by src/components/Blocks.astro.
const card = z.object({ tag: z.string().optional(), h3: z.string(), p: z.string().optional(), href: z.string().optional() });
const block = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hero"), eyebrow: z.string().optional(), h1: z.string(), lead: z.string().optional() }),
  z.object({ type: z.literal("split"), eyebrow: z.string().optional(), h2: z.string(), html: z.string() }),
  z.object({ type: z.literal("cards"), eyebrow: z.string().optional(), h2: z.string().optional(), cards: z.array(card) }),
  z.object({ type: z.literal("prose"), html: z.string() }),
  z.object({ type: z.literal("steps"), eyebrow: z.string().optional(), h2: z.string(), steps: z.array(z.object({ h3: z.string(), p: z.string() })) }),
  z.object({ type: z.literal("photo"), id: z.string(), caption: z.string().optional() }),
  z.object({ type: z.literal("diagram"), id: z.string(), eyebrow: z.string().optional(), h2: z.string().optional(), caption: z.string().optional() }),
  z.object({ type: z.literal("cta"), title: z.string().optional(), text: z.string().optional() }),
]);
const pages = defineCollection({
  loader: glob({ pattern: "*.json", base: "./src/content/pages" }),
  schema: z.object({ path: z.string(), title: z.string(), seo_title: z.string().optional(), description: z.string().optional().default(""), blocks: z.array(block),
    // Questions answered on the page (shown under "Questions", sent as FAQPage). Only real, checked answers (21 Dec 2026).
    faqs: z.array(z.object({ q: z.string(), a: z.string() })).optional() }),
});
export const collections = { guides, pages };
