// Marketing > Studio, text and picture posts (decision 149): real Facebook and Instagram posting, and carousel slides.
// The Desk never talks to Meta itself. It keeps the work in mkt_posts and starts the workflow social-post.yml (through the
// outbox, github.dispatch); the workflow (pipeline/social_post.py) asks /hooks/posts for its orders with GitHub's signed
// identity token, makes the slides (Library photos, Shortlist look) and posts with the company's publishing keys (the ones
// its reels use; GitHub secrets only), then reports each result here. LinkedIn and every other channel stay by hand.
// Slide pictures (decision 152): Library photos first; a slide with none is a text slide, unless an owner or manager
// approves AI pictures for it (ElevenLabs credits) or someone finds an Envato photo for it (Marketing > Library).

export const META = ["facebook", "instagram"]; // the platforms the Desk can post to itself
export const META_CONNECTOR = "meta.post";
export const POSTS_COLUMNS = { mkt_posts: { slides: "TEXT", slides_state: "TEXT", slides_error: "TEXT", slides_report: "TEXT", slides_ai: "TEXT" } };
export const MAX_SLIDES = 10;
export const AI_PICTURE_CREDITS = 330; // channels/shortlist/profile.json image_credits: what one AI picture costs (one paid retry if Claude finds it faulty)
const clip = (s, n) => String(s ?? "").trim().slice(0, n);
const https = (u) => /^https:\/\/\S+$/.test(u);

/** Slides as people type them: one block per slide, blocks split by an empty line; the first line is the headline, the rest
 *  the text, and a line "Photo: <words or lib-id>" picks the picture. Also takes the array the AI returns. */
export function parseSlides(v) {
  let arr = v;
  if (typeof v === "string") {
    try { const j = JSON.parse(v); if (Array.isArray(j)) arr = j; } catch { /* typed text */ }
    if (typeof arr === "string") arr = v.split(/\n\s*\n/).map((b) => b.split("\n").map((l) => l.trim()).filter(Boolean)).filter((l) => l.length).map((lines) => {
      const photo = lines.find((l) => /^photo\s*:/i.test(l)); const rest = lines.filter((l) => l !== photo);
      return { headline: rest[0] || "", body: rest.slice(1).join("\n"), photo: photo ? photo.replace(/^photo\s*:/i, "").trim() : "" }; });
  }
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, MAX_SLIDES).map((s) => ({ headline: clip(s?.headline, 120), body: clip(s?.body, 400), photo: clip(s?.photo ?? s?.photo_words, 120) })).filter((s) => s.headline || s.body);
}
export const slidesText = (slides) => (slides || []).map((s) => [s.headline, s.body, s.photo && `Photo: ${s.photo}`].filter(Boolean).join("\n")).join("\n\n");
export const assetsOf = (p) => String(p.assets || "").split(/\n/).map((a) => a.trim()).filter(https);

/** The slide numbers (1-based) an owner or manager approved AI pictures for, on the next Make the slides. */
export const aiSlides = (kit, p) => (kit.parse(p.slides_ai, []) || []).filter((n) => Number.isInteger(n) && n >= 1 && n <= MAX_SLIDES);

/** What picture each slide got, as the workflow reports it: a Library photo id, "ai" (with its shared-library id) or "text". */
export function slidesReport(v, n) {
  return (Array.isArray(v) ? v : []).slice(0, MAX_SLIDES).map((r) => ({ n: Math.round(+r?.n) || 0, source: String(r?.source || ""), want: clip(r?.want, 120), id: String(r?.id || "") }))
    .filter((r) => r.n >= 1 && r.n <= n).map((r) => ({ n: r.n, want: r.want,
      source: /^lib-\d{1,9}$/.test(r.source) || r.source === "ai" ? r.source : "text", ...(r.source === "ai" && /^[0-9a-f]{12}$/.test(r.id) ? { id: r.id } : {}) }));
}

/** Which of a post's channels the Desk posts itself: Facebook or Instagram rows connected to "meta.post". */
export function metaChannels(kit, entity, want) {
  const rows = kit.sql.all("SELECT platform, status, connector FROM mkt_channels WHERE entity = ?", entity);
  return want.filter((pl) => META.includes(pl) && rows.some((r) => r.platform === pl && r.status === "connected" && r.connector === META_CONNECTOR));
}

/** Refusals before an approved post goes out through Meta: Instagram needs pictures, a carousel 2 to 10. */
export function metaProblems(post, platforms) {
  const pics = assetsOf(post), out = [];
  if (post.kind === "carousel" && (pics.length < 2 || pics.length > 10)) out.push(post.slides_state === "queued" ? "The slides are still being made" : "A carousel needs 2 to 10 pictures: Make the slides first");
  if (platforms.includes("instagram") && !pics.length) out.push("Instagram needs a picture: add one (a Library photo link), or take Instagram off this post");
  if (post.kind === "text" && pics.length && platforms.includes("instagram")) out.push("A text post has no picture for Instagram: change it to a picture post");
  return out;
}

/** Start the workflow for one company's bot channel (one run takes every waiting order). */
export function dispatch(kit, entity, channel, why) {
  if (kit.sql.all("SELECT 1 FROM outbox WHERE status IN ('queued', 'sending') AND kind = 'github.dispatch' AND entity = ? AND payload LIKE '%social-post.yml%' LIMIT 1", entity).length) return null;
  return kit.outbox.add("github.dispatch", { entity, title: `Posts: ${why}`, area: "marketing", payload: { workflow: "social-post.yml", inputs: { channel } } });
}

/** POST /hooks/posts (pipeline/social_post.py), signed by GitHub. body.op:
 *   orders  { channel }                                   -> { slides: [...], posts: [...] }  (each handed out once: state "sending")
 *   slides  { channel, post_id, assets: [url...] }        -> the made slides become the post's pictures
 *   slides_failed { channel, post_id, error }
 *   posted  { channel, post_id, platform, url, id }       -> that channel is ticked off; all ticked -> posted
 *   post_failed { channel, post_id, platform, error }     -> the post fails with the reason; Ready to post tries again */
export function postsHook(kit, body, h) {
  const entity = h.entityOf(body.channel);
  if (!entity) return { ignored: "No entity has this bot channel (Marketing > Settings, Reels bot channel)." };
  const one = (id) => kit.sql.all("SELECT * FROM mkt_posts WHERE id = ? AND entity = ?", +id, entity)[0] || kit.fail(404, "No such post for this channel");
  const op = String(body.op || "");
  if (op === "orders") {
    const slides = kit.sql.all("SELECT * FROM mkt_posts WHERE entity = ? AND slides_state = 'queued' ORDER BY id LIMIT 10", entity).map((p) => {
      h.setPost(kit, p, { slides_state: "making" }, "slides_start");
      return { post_id: p.id, title: p.title, pillar: p.pillar || "", slides: parseSlides(p.slides), ai: aiSlides(kit, p) }; });
    const posts = [];
    for (const p of kit.sql.all("SELECT * FROM mkt_posts WHERE entity = ? AND status = 'scheduled' ORDER BY id LIMIT 20", entity)) {
      const delivery = kit.parse(p.delivery, []) || [], mine = delivery.filter((d) => d.via === "meta" && !d.done && !d.sending);
      if (!mine.length) continue;
      const camp = p.campaign_id && kit.sql.all("SELECT * FROM mkt_campaigns WHERE id = ?", p.campaign_id)[0];
      for (const d of mine) { d.sending = kit.now();
        posts.push({ post_id: p.id, platform: d.platform, kind: p.kind, text: h.textFor(p, d.platform), images: assetsOf(p), link: camp && d.platform === "facebook" ? h.utm(kit, camp, "facebook") : null }); }
      h.setPost(kit, p, { delivery: JSON.stringify(delivery) }, "sending");
    }
    return { slides, posts };
  }
  const p = one(body.post_id);
  if (op === "slides") {
    const urls = (Array.isArray(body.assets) ? body.assets : []).map((u) => clip(u, 500)).filter((u) => /^https:\/\/media\.reva-works\.com\/posts\//.test(u)).slice(0, MAX_SLIDES);
    if (urls.length < 2) kit.fail(400, "A carousel needs at least 2 slides");
    if (["scheduled", "posted"].includes(p.status)) return { ignored: "The post is already on its way out" };
    const report = slidesReport(body.report, urls.length), slides = parseSlides(p.slides);
    for (const r of report) if (r.source === "ai" && r.id && slides[r.n - 1]) slides[r.n - 1].photo = `ai:${r.id}`; // a remake reuses the paid picture
    h.setPost(kit, p, { assets: urls.join("\n"), slides_state: "ready", slides_error: null, slides_report: JSON.stringify(report), slides_ai: null,
      ...(report.some((r) => r.source === "ai" && r.id) ? { slides: JSON.stringify(slides) } : {}),
      ...(["approved", "failed"].includes(p.status) ? { status: "draft", approved_by: null } : {}) }, "slides"); // new pictures need a fresh look: an approved carousel goes back to draft
    return { post_id: p.id, slides: urls.length };
  }
  if (op === "slides_failed") { h.setPost(kit, p, { slides_state: "failed", slides_error: clip(body.error || "unknown error", 300), slides_ai: null }, "slides_failed"); return { post_id: p.id }; } // never re-spent by itself
  if (op === "posted" || op === "post_failed") {
    const delivery = kit.parse(p.delivery, []) || [], d = delivery.find((x) => x.via === "meta" && x.platform === body.platform);
    if (!d) kit.fail(400, "That channel is not waiting for the bot on this post");
    if (op === "posted") {
      Object.assign(d, { done: true, sending: undefined, url: /^https:\/\//.test(body.url || "") ? clip(body.url, 300) : null, meta_id: clip(body.id, 60) || null, at: kit.now() });
      const all = delivery.every((x) => x.done);
      h.setPost(kit, p, { delivery: JSON.stringify(delivery), ...(all ? { status: "posted", posted_at: kit.now() } : {}) }, all ? "posted" : "sync");
    } else {
      d.sending = undefined; d.error = clip(body.error || "unknown error", 300);
      h.setPost(kit, p, { delivery: JSON.stringify(delivery), status: "failed", fail_reason: `${body.platform}: ${d.error}` }, "fail");
    }
    return { post_id: p.id };
  }
  kit.fail(400, "Unknown op");
}
