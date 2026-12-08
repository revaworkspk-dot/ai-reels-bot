// The one place that talks to Claude. Everything else hands this a request and gets data back, so tests can swap it out.
// Needs the Worker secret ANTHROPIC_API_KEY; without it the AI features wait and say so. AI_MODEL overrides the model.
import Anthropic from "@anthropic-ai/sdk";
import { MODELS, DEFAULT_MODEL } from "./models.js";

export function claude(env) {
  if (!env.ANTHROPIC_API_KEY) return null;
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 120_000 });
  const model = MODELS[env.AI_MODEL] ? env.AI_MODEL : DEFAULT_MODEL; // the owners can choose another in the Desk (setting ai.model)
  const pick = (m) => (MODELS[m] ? m : model);
  const fallback = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }; // a declined request is re-run on a fallback model in the same call
  const explain = (e) => e instanceof Anthropic.AuthenticationError ? "The Claude key was refused. Check the ANTHROPIC_API_KEY secret."
    : e instanceof Anthropic.RateLimitError ? "Claude is rate-limited right now. It will be tried again."
    : e instanceof Anthropic.APIError ? `Claude answered with an error (${e.status ?? "no status"}).` : String(e?.message || e);
  return {
    model, explain,
    /** One document or question in, one JSON object out (shaped by `schema`). */
    async complete({ system, content, schema, max_tokens = 16000, effort, model: m }) {
      const res = await client.beta.messages.create({ model: pick(m), max_tokens, system, messages: [{ role: "user", content }],
        output_config: { ...(effort ? { effort } : {}), format: { type: "json_schema", schema } }, ...fallback });
      if (res.stop_reason === "refusal") throw new Error("Claude declined to read this.");
      if (res.stop_reason === "max_tokens") throw new Error("The answer was cut off. The document may be too long.");
      const text = res.content.find((b) => b.type === "text")?.text;
      if (!text) throw new Error("Claude sent no answer.");
      return { output: JSON.parse(text), usage: res.usage };
    },
    /** One turn of a conversation with tools. Returns the raw message; the caller runs the tools and loops.
     *  Cached: the instructions and tools once (marker on the system block), and the growing conversation (top-level marker),
     *  so each later turn re-reads the attachments and earlier turns at the cache price instead of the full price. */
    turn: ({ system, messages, tools, max_tokens = 16000, model: m, effort }) => client.beta.messages.create({ model: pick(m), max_tokens,
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }], tools, messages, cache_control: { type: "ephemeral" },
      ...(effort ? { output_config: { effort } } : {}), ...fallback }),
  };
}
