# Building a Desk module

The Desk is a kernel (`src/core.js`) plus department modules. A module is **three files it alone owns**:

| File | What |
|---|---|
| `src/modules/<id>.js` | data, rules, agents, AI jobs (pure, synchronous, no imports from outside `src/`) |
| `public/views/<id>.js` | its screens (browser ES module, imports only from `/ui.js` and other `/views/*.js` exports) |
| `test/<id>.test.mjs` | `node --test` tests using `test/helper.mjs` |

Optional own files: `public/views/<id>.css` (the view may add `<link rel=stylesheet>` to `document.head` once). Do **not** edit
`core.js`, `worker.js`, `jobs.js`, `ai.js`, `ui.js`, `app.js`, `app.css`, the two `index.js` files or another module's files.
If the kernel lacks something, work around it inside your module and list the gap in your final report.

Public repo: no real names, addresses, keys, partner or client data anywhere (code, tests, seed data: invented only, marked "Sample").
ATC wording: introducer only; never "financing", "loans", "capital" in anything outward. Plain English in every label and message.

## Backend module (`export default { ... }`)

```js
export default {
  id: "accounts", label: "Accounts", area: "accounts",   // area: one of sales, clients, marketing, accounts, books, hr, vault ("core" = everyone)
  schema: `CREATE TABLE IF NOT EXISTS ...;`,            // only IF NOT EXISTS statements; every table needs id, entity, created_at, updated_at
  columns: { invoices: { po_number: "TEXT" } },          // columns added later to an existing table (TEXT / INTEGER / REAL, optional NOT NULL DEFAULT)
  backfill(sql) {},                                     // runs on every start after the schema: fix old rows; must do nothing when nothing is left
  resources: { invoices: { ...def } },                  // generic list/get/create/change/delete at /api/invoices
  routes: { "accounts-report": (kit, req) => kit.ok({...}) },   // /api/accounts-report[/id[/sub]]; req = { m, id, sub, body, q }
  pipelines: { hiring: { entity, name, prefix, stages, closed, fields, reason_for?, won?, next? } },
  executable: { "invoice.create": { label, auto: false, chat?: true, outward?: true, payload?: "hint for the chat", run(kit, payload, proposal) { return { resource, id }; } } },
  // chat: true = internal record-keeping that runs at once when a person asks for it in Ask the Desk (unless the owners set it to ask first);
  // outward: true = a client or the public would see it, so from the chat it always waits for approval. payload: what the chat should send.
  agents: [{ id, name, about, run(kit) { return [{ entity, kind, title, body, payload, dedupe, confidence?, text? }]; } }],
  ai: { "content.draft": { build(kit, job) { return { system, content, schema, effort? }; }, apply(kit, job, output) { return result; } } },
  intake: { receipt: { label, hint, fields: { vendor: { type: ["string","null"] }, ... }, apply(kit, { file, fields, entity, confidence, summary }) { return { summary, ref_type, ref_id, expires?, review?, links? }; } } },
  public: { "client-upload": (kit, link, req) => kit.ok({...}) },   // reached through kit.link.create(...) addresses
  hooks: { reels: (kit, body) => ({...}) },             // a verified call from our own bots: /hooks/<name>, checked in worker.js (runs as a house user)
  connectors: { "github.dispatch": { label, about, needs: ["GITHUB_DISPATCH_TOKEN", "GITHUB_REPO"] } },
  tiles(kit) { return [{ label, value, hint, go: "#/accounts/Invoices", tone }]; },   // Home dashboard; respect kit.scope (entities)
  search(kit, term, like) { return [{ type, title, sub, entity, go }]; },
  onDeal(kit, deal, before) {},                         // called after a deal is created (before = null) or moved
  seed(kit) {},                                         // invented sample records for test mode (kit.user is an owner)
  exportTables: ["invoices"],
};
```

**Resource definition**: `{ table?, fields, required?, order?, write?: roles, remove?: roles, enums: {f: [...]}, dates: [], numbers: [], bools: [],
json: [], filters: [], search: [], defaults: {}, prepare(kit, row, before), after(kit, rec, before), beforeDelete(kit, rec), shape(rec, kit),
scope(kit) -> { where, args }, actions: { name(kit, rec, body) -> data }, redact: [columns kept out of the history] }`. `fields` are the only columns a caller may set; `entity` must be one of
them. `prepare` may change `row` (computed columns: add them to `row` even if not in `fields`) or `kit.fail(400, "…")`. `actions.x` answers
`POST /api/<res>/<id>/x`. The kernel fences by entity and by the module's `area`, validates, and writes the history line.

**The kit** (see `makeKit` in core.js): `sql.all/run`, `user`, `mine` (entities), `scope` (entities chosen on screen: use it in reports and tiles),
`today`, `now()`, `fail(status, msg)`, `ok(data, status)`, `has(area)`, `need(area)`, `can(...roles)`, `canWrite(roles?)`, `entityOf(v)`,
`create(resource, body)`, `update(resource, id, set)`, `get(resource, id)`, `remove(resource, id)` (as the Delete button: beforeDelete, then a history line), `createDeal(body)`, `moveDeal(deal, body)`, `addActivity(deal, kind, text)`,
`startPlaybook(pb, { ref_type, ref_id, label, start, owner_id })`, `log(action, resource, id, entity, before, after)`, `userName(id)`,
`setting(entity, key, fallback)` / `setSetting` (entity `"*"` = both), `nextNumber(key)`, `addDays(date, n)`, `round2(n)`, `isDate(v)`, `parse(json, fallback)`,
`act({...})` (file a proposal and run it at once if the owners' autonomy rules allow: this is how agents and AI results do things),
`blob.put/get/meta`, `ai.enqueue(kind, { entity, input, blobs, ref_type, ref_id })`, `ai.on`, `outbox.add(kind, { entity, title, payload })`,
`link.create(kind, { entity, ref_type, ref_id, label, days, max_uses }) -> { token, path }`, `seal(text, aad)` / `open(sealed, aad)` (vault encryption; `aad` binds the value to its row, e.g. `vault-item:12`), `sealedFresh(sealed)`.

Rules: money is a plain number rounded with `kit.round2`, currency defaults to the entity setting `company.currency` or "AED"; dates are
`YYYY-MM-DD`; anything an agent or the AI wants to do goes through `kit.act` with a stable `dedupe` key; nothing outward (a message to a
client, a public post, a payment) is ever sent directly: it becomes a proposal (`auto: false`) or an outbox item created by an approved proposal.
Kernel tables you can read and link to: users, companies, contacts, tasks (ref_type/ref_id), dated_items (ref_type/ref_id), templates, files
(ref_type/ref_id, blob_id, kind, data, expires), deals (+value, currency, client_id, campaign_id, source, reel_id, pillar), activities, proposals, events.

## Screens (`public/views/<id>.js`)

```js
import { $, api, state, scoped, head, tiles, table, list, row, board, cardBtn, bars, facts, section, split, tag, etag, btn, ask, dialog, act,
  writer, can, has, note, day, when, money, label, today, go, setParams, entityField, peopleOptions, person, dropzone, upload, shrink, fileLink, toast } from "/ui.js";
export default { id: "accounts", label: "Accounts", group: "Departments", area: "accounts", tabs: { Invoices: async ({ params }) => [nodes...] } };
```

A tab returns an array of DOM nodes built with `$` (always `textContent`, never HTML strings). After a change call `state.refresh()` (the
`act(fn)` and `ask(...)` helpers do it). Lists respect the entity switch: wrap list addresses in `scoped("invoices?status=sent")`.
One record's sheet opens with `setParams({ id })` and reads `params.id`. `pipelineView({ area, title })` from `/views/sales.js` gives a full
pipeline board for any pipeline whose area is yours. A screen with unsaved work sets `state.dirty` to the question to ask (e.g. "The outcome is not saved yet. Leave without saving?"); leaving the screen or closing the tab then asks first, and `state.dirty = false` once saved (Sales > Leads does this). A module may export `visible(tabName)` to show fewer tabs to some people (Sales shows staff only Leads, Pipeline and Contacts); hidden tabs still open from a link. Look (owners' decision 8 Dec 2026): Fiori with the Horizon theme and the 72 font,
through UI5 Web Components (`ui5-*` tags, bundled by `npm run build` into `public/ui5/`). The `ui.js` helpers already give the Fiori parts
(`btn` = ui5-button, `tag` = ui5-tag, `toast` = ui5-toast, `dialog`/`ask` = Fiori dialog, `tiles` = launchpad tiles, `table` = responsive
table, `head` = page header with actions); other `ui5-*` components may be used if they are imported in `ui5/entry.js`. Colours only
through the theme variables (`var(--sap...)`, or the short names at the top of `app.css`). No SAP logo or the name "SAP" in the product.
No emoji; every screen must work at 390px wide; empty states say what will appear and how. Reports use `tiles`, `bars` and `table`.
Printed invoices and quotes (`.sheet` in `views/accounts.css`) keep the company letterhead, not the Fiori look.

## Tests

```js
import { world, days } from "./helper.mjs";
const { owner, call, raw, refuses, person, ai, agents, pub, sys } = world();
call(owner, "POST", "invoices", {...}).record;  refuses(403, () => call(person("Sam"), "GET", "invoices"));
await ai((req) => ({...what the model would answer...}));  agents("collections");
```
Run `npm test` in `erp/` (all files must pass, including the kernel's). Cover: entity and area fences, the money maths, each agent, each
intake type, each proposal kind, and the seed (`call(owner, "POST", "seed")` must not throw).
