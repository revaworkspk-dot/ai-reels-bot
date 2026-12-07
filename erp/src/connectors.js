// Sending things out of the Desk (posting, starting a bot run). One function per outbox kind; each needs its own secret
// on the Worker and does nothing without it. Modules describe their kinds in `connectors`; the sending lives here.
export const SENDERS = {
  /** Start one of this repository's bot workflows (reels scout, make a reel, publish). payload = { workflow, inputs } */
  "github.dispatch": async (env, payload) => {
    const repo = env.GITHUB_REPO, wf = String(payload.workflow || "");
    if (!/^[\w.-]+\.yml$/.test(wf)) throw new Error("Unknown workflow");
    const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${wf}/dispatches`, { method: "POST",
      headers: { authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`, accept: "application/vnd.github+json", "user-agent": "desk", "content-type": "application/json" },
      body: JSON.stringify({ ref: "main", inputs: payload.inputs || {} }) });
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    return { started: wf };
  },
};
