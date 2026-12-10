// Stand-ins for the Cloudflare runtime's built-in modules, so src/worker.js can be loaded in Node tests.
export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
export class EmailMessage { constructor(from, to, raw) { Object.assign(this, { from, to, raw }); } }
