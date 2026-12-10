export async function resolve(spec, ctx, next) {
  if (spec === "cloudflare:workers" || spec === "cloudflare:email") return { url: new URL("./cloudflare.mjs", import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
}
