// The Claude models the owners can choose for the Desk's AI (Automation > Autonomy), with list prices in US$ per million
// tokens (input, output, cache read, 5-minute cache write) used to show what each request cost. Check prices at anthropic.com/pricing.
export const MODELS = {
  "claude-opus-5-5": { label: "Opus 5.5 (most capable, dearest)", in: 4, out: 20, read: 0.2, write: 5 },
  "claude-sonnet-5-5": { label: "Sonnet 5.5 (default, about half the price of Opus)", in: 2, out: 10, read: 0.1, write: 2.5 },
  "claude-haiku-5-5": { label: "Haiku 5.5 (cheapest, about a fortieth)", in: 0.1, out: 0.5, read: 0.01, write: 0.125 },
};
export const DEFAULT_MODEL = "claude-sonnet-5-5"; // owners, 8 Dec 2026: Sonnet to keep the cost down
export const EFFORTS = ["low", "medium", "high"];
/** US$ for one or more responses' usage on a model. */
export function costOf(model, u = {}) {
  const p = MODELS[model] || MODELS[DEFAULT_MODEL];
  return ((u.input_tokens || 0) * p.in + (u.output_tokens || 0) * p.out + (u.cache_read_input_tokens || 0) * p.read + (u.cache_creation_input_tokens || 0) * p.write) / 1e6;
}
/** Adds one response's usage into a running total. */
export function addUsage(total, u = {}) {
  for (const k of ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"]) total[k] = (total[k] || 0) + (u[k] || 0);
  return total;
}
