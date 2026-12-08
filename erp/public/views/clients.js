// Clients: the register of companies and people the firms look after, each client's sheet (people and shares, KYC,
// documents and what is still missing, dates that run out, delivery work), renewals, KYC reviews, delivery, partners.
// Photos of licences, passports, visas, Emirates IDs, tenancies and company papers are read by the AI and filed here.
import { $, api, state, scoped, head, tiles, table, list, row, section, split, tag, etag, btn, ask, dialog, act, writer, can, note, day, when,
  label, today, setParams, entityField, peopleOptions, person, dropzone, upload, shrink, fileLink, toast, facts, ENTITY } from "/ui.js";
import { pipelineView } from "/views/sales.js";

if (!document.querySelector('link[href="/views/clients.css"]')) document.head.append($("link", { rel: "stylesheet", href: "/views/clients.css" }));

const STATUS = { prospect: ["Prospect", ""], onboarding: ["Onboarding", "gold"], active: ["Active", "green"], dormant: ["Dormant", ""], closed: ["Closed", "late"] };
const KYC = { approved: ["KYC done", "green"], "in-progress": ["KYC in progress", "gold"], declined: ["KYC declined", "late"] };
const PARTNER_KINDS = ["free-zone", "mainland-authority", "bank", "pro-agent", "typing-centre", "auditor", "insurer", "translator", "other"];
const status = (s) => tag(...(STATUS[s] || [label(s || ""), ""]));
const kycTag = (c) => c.kyc_status ? tag(...KYC[c.kyc_status]) : tag("No KYC yet", "gold");
const left = (n) => (n < 0 ? tag(`Expired ${-n} days ago`, "late") : n <= 7 ? tag(n === 0 ? "Today" : `${n} days`, "late") : n <= 30 ? tag(`${n} days`, "gold") : tag(`${n} days`));
const fail = (e) => toast(e.message, "bad");
const opts = (list) => list.map((v) => ({ value: v, label: label(v) }));
const pick = (k, choices, v, all) => { const s = $("select", { ariaLabel: all, onchange: (e) => setParams({ [k]: e.target.value, id: "" }) }, ...[["", all], ...choices].map(([value, t]) => $("option", { value, textContent: t, selected: String(value) === String(v || "") }))); return s; };
const searchBox = (q, text) => $("span", { className: "inline" }, $("input", { type: "search", placeholder: text, value: q || "", ariaLabel: text, onchange: (e) => setParams({ q: e.target.value, id: "" }) }));
const openClient = (id) => { location.hash = `#/clients/Clients?id=${id}`; };
async function copy(text) { try { await navigator.clipboard.writeText(text); toast("Copied."); } catch { toast("This browser would not copy it. Select the text and copy it by hand.", "bad"); } }

/** Send dropped files to the AI reader; with a client, they are filed on that client. */
async function sendDocs(files, { entity, client } = {}) {
  let n = 0;
  for (const f of files) {
    try { const blob = await upload(await shrink(f));
      await api("POST", "inbox", { blob_id: blob.id, entity: client?.entity || entity || undefined, note: client ? `A document for our client ${client.name}.` : "Sent from Clients: a client's licence, passport, visa, Emirates ID, tenancy or company papers.",
        ...(client ? { ref_type: "client", ref_id: client.id } : {}) }); n++; }
    catch (e) { toast(`${f.name}: ${e.message}`, "bad"); }
  }
  if (n) toast(`${n} sent. ${state.me.ai ? "The Desk is reading them and files each one on the right client." : "Stored; they are read once the AI key is connected."}`);
  await state.refresh();
  if (n && state.me.ai) for (const ms of [6000, 15000, 30000]) setTimeout(() => location.hash.includes("clients") && state.refresh(), ms);
}

// ---------- forms ----------
function editClient(c) {
  const v = c || { type: "company", status: "onboarding" }, d = (k, l, hint) => ({ key: k, label: l, type: "date", value: v[k], hint });
  return ask(c ? `Change: ${c.name}` : "New client", [...(c ? [] : entityField()),
    { key: "type", label: "Company or person", options: [{ value: "company", label: "Company" }, { value: "individual", label: "Individual" }], value: v.type },
    { key: "name", label: "Legal name", value: v.name, required: true }, { key: "trade_name", label: "Trade name", value: v.trade_name },
    { key: "status", label: "Status", options: opts(Object.keys(STATUS)), value: v.status }, { key: "owner_id", label: "Account manager", options: peopleOptions(), value: String(v.owner_id ?? "") },
    { key: "licence_no", label: "Licence number", value: v.licence_no }, { key: "authority", label: "Licensing authority or free zone", value: v.authority },
    { key: "legal_form", label: "Legal form", value: v.legal_form, placeholder: "e.g. FZ-LLC, LLC, sole establishment" }, { key: "activity", label: "Licensed activity", value: v.activity },
    d("licence_issue", "Licence issued"), d("licence_expiry", "Licence expires", "Renewal reminders start 60 days before"),
    { key: "establishment_card", label: "Establishment card number", value: v.establishment_card }, d("establishment_expiry", "Establishment card expires"),
    { key: "tenancy_ref", label: "Tenancy or Ejari number", value: v.tenancy_ref }, d("tenancy_expiry", "Tenancy ends"),
    { key: "email", label: "Email", type: "email", value: v.email }, { key: "phone", label: "Phone", value: v.phone }, { key: "address", label: "Address", value: v.address }, { key: "country", label: "Country", value: v.country },
    { key: "notes", label: "Notes", type: "textarea", value: v.notes }],
    async (x) => { const body = { ...x, owner_id: x.owner_id ? +x.owner_id : null };
      for (const k of ["licence_issue", "licence_expiry", "establishment_expiry", "tenancy_expiry"]) body[k] = x[k] || null;
      if (c) return api("PATCH", `clients/${c.id}`, body);
      const { record } = await api("POST", "clients", body); setTimeout(() => openClient(record.id)); }, { wide: true });
}

function editPerson(c, p, roles) {
  const v = p || { role: c.type === "individual" ? "individual" : "shareholder" }, d = (k, l) => ({ key: k, label: l, type: "date", value: v[k] });
  return ask(p ? `Change: ${p.name}` : `Add a person to ${c.name}`, [{ key: "name", label: "Full name, as on the passport", value: v.name, required: true },
    { key: "role", label: "Role", options: opts(roles), value: v.role }, { key: "position", label: "Job title", value: v.position },
    { key: "share_pct", label: "Share held, in percent", type: "number", value: v.share_pct, hint: "25% or more marks them as a beneficial owner" },
    { key: "ubo", label: "Beneficial owner", type: "checkbox", value: !!v.ubo }, { key: "pep", label: "Politically exposed person", type: "checkbox", value: !!v.pep },
    { key: "nationality", label: "Nationality", value: v.nationality }, d("dob", "Date of birth"),
    { key: "passport_no", label: "Passport number", value: v.passport_no }, d("passport_expiry", "Passport expires"),
    { key: "visa_no", label: "Visa file number", value: v.visa_no }, d("visa_expiry", "Visa expires"),
    { key: "emirates_id", label: "Emirates ID number", value: v.emirates_id }, d("emirates_id_expiry", "Emirates ID expires"),
    { key: "email", label: "Email", type: "email", value: v.email }, { key: "phone", label: "Phone", value: v.phone }, { key: "notes", label: "Notes", type: "textarea", value: v.notes }],
    (x) => { const body = { ...x, share_pct: x.share_pct === "" ? null : +x.share_pct };
      if (!p && x.ubo === false && body.share_pct >= 25) delete body.ubo; // let the 25% rule decide on a new person
      for (const k of ["dob", "passport_expiry", "visa_expiry", "emirates_id_expiry"]) body[k] = x[k] || null;
      return p ? api("PATCH", `client-people/${p.id}`, body) : api("POST", "client-people", { ...body, client_id: c.id }); }, { wide: true });
}

function kycDialog(c, checks, last) {
  const boxes = Object.entries(checks).map(([k, text]) => $("label", { className: "check" }, $("input", { type: "checkbox", value: k, checked: !!last?.checks?.includes(k) }), text));
  const risk = $("select", { ariaLabel: "Risk" }, ...["low", "medium", "high"].map((r) => $("option", { value: r, textContent: label(r), selected: r === (last?.risk || "medium") })));
  const st = $("select", { ariaLabel: "Result" }, ...[["in-progress", "Still in progress"], ["approved", "Approved: every check done"], ["declined", "Declined"]].map(([v, t]) => $("option", { value: v, textContent: t })));
  const notes = $("textarea", { rows: 3 });
  dialog(`KYC review: ${c.name}`, [note("Tick what has been done. Approving needs every check; a high-risk client needs an owner or manager. The next review date follows the risk: 1, 2 or 3 years."),
    ...boxes, $("label", {}, "Risk", risk), $("label", {}, "Result", st), $("label", {}, "Notes", notes)],
    () => api("POST", "client-kyc", { client_id: c.id, risk: risk.value, status: st.value, notes: notes.value, checks: boxes.map((b) => b.firstChild).filter((x) => x.checked).map((x) => x.value) }), { save: "Save the review", wide: true });
}

function uploadLinkDialog(c, options, missing) {
  const boxes = options.map((o) => $("label", { className: "check" }, $("input", { type: "checkbox", value: o.key, checked: missing.includes(o.key) }), o.label));
  const msg = $("textarea", { rows: 2, placeholder: "Optional note shown on the page" }), daysIn = $("input", { type: "number", min: "1", max: "60", value: "14" });
  dialog(`Upload link for ${c.name}`, [note("A private page where the client sends photos or PDFs of what you ask for. Each file is read by the AI and filed on this client. The address is shown once."),
    ...boxes, $("label", {}, "Note for the client", msg), $("label", {}, "Days it stays open", daysIn)],
    async () => {
      const r = await api("POST", `clients/${c.id}/upload-link`, { docs: boxes.map((b) => b.firstChild).filter((x) => x.checked).map((x) => x.value), note: msg.value, days: +daysIn.value || 14 });
      const url = location.origin + r.path, text = r.message.replace("{link}", url);
      setTimeout(() => dialog("Send this to the client", [note(`The link works until ${day(r.expires)}. It is not shown again: copy it now.`),
        $("input", { className: "linkbox", readOnly: true, value: url, onfocus: (e) => e.target.select() }),
        $("textarea", { className: "msgbox", value: text }),
        $("div", { className: "a" }, btn("Copy the link", () => copy(url), "ghost small"), btn("Copy the message", () => copy(text), "small"))], null, { wide: true }));
    }, { save: "Make the link", wide: true });
}

// ---------- one client's sheet ----------
async function clientPage(id) {
  const s = await api("GET", `client-sheet/${id}`), c = s.client, w = writer(), boss = can("owner", "manager");
  const missing = s.checklist.filter((d) => !d.done), last = s.kyc[0];
  const startPb = () => ask(`Start a checklist for ${c.name}`, [{ key: "playbook_id", label: "Checklist", options: s.playbooks.map((p) => ({ value: String(p.id), label: p.name })), required: true },
    { key: "start", label: "Starting", type: "date", value: today() }], (v) => api("POST", `clients/${c.id}/start-playbook`, { playbook_id: +v.playbook_id, start: v.start }).then(() => toast("Started. The steps are on this client's task list.")));
  const pickDocs = () => ask("Documents to ask for", [{ key: "docs", label: "Ask for", type: "textarea", value: c.required_docs.join(", "), hint: `Keys, separated by commas: ${s.doc_options.map((o) => o.key).join(", ")}` }],
    (v) => api("PATCH", `clients/${c.id}`, { required_docs: v.docs.split(",").map((x) => x.trim()).filter(Boolean) }));
  const actions = [btn("All clients", () => setParams({ id: "" }), "ghost"),
    w && btn("Change", () => editClient(c)),
    w && c.status !== "closed" && btn("Upload link", () => uploadLinkDialog(c, s.doc_options, missing.map((d) => d.key)), "gold"),
    w && s.playbooks.length > 0 && btn("Start a checklist", startPb, "ghost"),
    w && btn("KYC review", () => kycDialog(c, s.kyc_checks, last), "ghost"),
    boss && btn("Delete", act(async () => { if (confirm(`Delete ${c.name}? Only a client with no deals and no documents can be deleted; otherwise set the status to closed.`)) { await api("DELETE", `clients/${c.id}`); setParams({ id: "" }); } }), "no")];
  const deal = (d) => row(`${d.ref} · ${d.title}`, [d.pipeline_name, d.stage, d.next_action && `Next: ${d.next_action}${d.next_date ? " by " + day(d.next_date) : ""}`].filter(Boolean),
    btn("Open", () => { location.hash = `#/${d.area}/${d.area === "clients" ? "Delivery" : "Pipeline"}?pipeline=${d.pipeline}&deal=${d.id}`; }, "ghost small"));
  const open = s.tasks.filter((t) => t.status === "open");
  return [head(c.name, ...actions.filter(Boolean)),
    $("p", { className: "m" }, etag(c.entity), " ", status(c.status), " ", kycTag(c), c.risk ? [" ", tag(`${label(c.risk)} risk`, c.risk === "high" ? "late" : "")] : null),
    split(section("Details", facts([["Type", label(c.type)], ["Trade name", c.trade_name], ["Licence", [c.licence_no, c.authority].filter(Boolean).join(" · ")], ["Legal form", c.legal_form], ["Activity", c.activity],
        ["Licence dates", c.licence_issue || c.licence_expiry ? `${day(c.licence_issue) || "?"} to ${day(c.licence_expiry) || "?"}` : null], ["Establishment card", [c.establishment_card, c.establishment_expiry && `expires ${day(c.establishment_expiry)}`].filter(Boolean).join(" · ")],
        ["Tenancy", [c.tenancy_ref, c.tenancy_expiry && `ends ${day(c.tenancy_expiry)}`].filter(Boolean).join(" · ")], ["Email", c.email], ["Phone", c.phone], ["Address", [c.address, c.country].filter(Boolean).join(", ")],
        ["Account manager", person(c.owner_id)], ["Contact", s.contact && [s.contact.name, s.contact.email, s.contact.phone].filter(Boolean).join(" · ")], ["Next KYC review", c.kyc_next && day(c.kyc_next)], ["Notes", c.notes]])),
      section("Dates that run out", list(s.dated_items, (d) => row(d.title, [day(d.expires), left(d.days_left)]), "No dates on file. Licence, card, tenancy, passport, visa and Emirates ID dates appear here and the Renewals agent watches them."))),
    section(`People${s.people.length ? ` · shares add up to ${s.ownership}%` : ""}`,
      table([{ label: "Name", get: (p) => p.name }, { label: "Role", get: (p) => $("span", {}, label(p.role), !!p.ubo && [" ", tag("Owner", "navy")], !!p.pep && [" ", tag("PEP", "late")]) },
        { label: "Share", get: (p) => (p.share_pct == null ? "" : `${p.share_pct}%`), num: true }, { label: "Passport", get: (p) => [p.passport_no, p.passport_expiry && ` to ${day(p.passport_expiry)}`].filter(Boolean).join("") },
        { label: "Visa", get: (p) => (p.visa_expiry ? day(p.visa_expiry) : "") }, { label: "Emirates ID", get: (p) => (p.emirates_id_expiry ? day(p.emirates_id_expiry) : "") }], s.people,
        { onRow: w ? (p) => editPerson(c, p, s.roles) : null, empty: "Nobody on file yet. Add the owners and managers, or drop their passports below and the Desk adds them." }),
      w && $("div", { className: "a" }, btn("Add a person", () => editPerson(c, null, s.roles), "ghost small"))),
    split(section("Documents", $("ul", { className: "checklist" }, ...s.checklist.map((d) => $("li", { className: d.done ? "done" : "todo" }, $("b", { textContent: d.done ? "On file" : "Missing" }), $("span", { textContent: d.label })))),
        w && $("div", { className: "a" }, btn("Change what we ask for", pickDocs, "ghost small")),
        w && dropzone("Drop this client's documents", (fs) => sendDocs(fs, { client: c })),
        list(s.files, (f) => row(fileLink(f), [f.kind ? label(f.kind) : "Not read yet", f.status === "needs-review" ? tag("Check it", "gold") : f.status === "reading" ? tag("Reading") : null, f.expires && `expires ${day(f.expires)}`, f.source === "upload-link" ? "sent by the client" : null, day(f.created_at.slice(0, 10))].filter(Boolean)), "No documents yet.")),
      section("Upload links", list(s.links, (l) => row(l.docs.join(", ") || l.label, [l.open ? tag("Open", "green") : tag("Closed"), `until ${day(l.expires)}`, `${l.uses} sent`, when(l.created_at)],
          w && l.open && btn("Close", act(() => api("POST", `clients/${c.id}/close-link`, { link_id: l.id })), "ghost small")), "No links yet. Upload link makes a private page where the client sends what is missing."))),
    split(section("Work", list(s.deals, deal, "No sales or delivery records linked yet."), list(open, (t) => row(t.title, [t.due && day(t.due), t.due && t.due < today() ? tag("Late", "late") : null, person(t.owner_id)].filter(Boolean),
        w && btn("Done", act(() => api("PATCH", `tasks/${t.id}`, { status: "done" })), "small")), "No open tasks for this client.")),
      section("KYC history", list(s.kyc, (k) => row(`${label(k.status)} · ${label(k.risk)} risk`, [k.reviewed_on && `reviewed ${day(k.reviewed_on)}`, k.next_review && `next ${day(k.next_review)}`, `${k.checks.length} of ${Object.keys(s.kyc_checks).length} checks`, k.notes].filter(Boolean)),
        "No KYC review yet. Press KYC review to record one.")))];
}

// ---------- tabs ----------
async function overview() {
  const [{ tiles: t }, r] = await Promise.all([api("GET", scoped("dashboard")).then((d) => d.sections.find((s) => s.id === "clients") || { tiles: [] }), api("GET", scoped("client-renewals?days=30"))]);
  return [head("Clients", writer() && btn("New client", () => editClient(), "gold")), tiles(t),
    writer() && dropzone("Drop licences, passports, visas and company papers", (fs) => sendDocs(fs, { entity: state.entity })),
    note("A trade licence opens or updates the client and tracks its renewal; a passport, visa or Emirates ID updates the person; a tenancy or Ejari tracks its end date; an MOA records the owners and shares. Anything the Desk is unsure about waits for a check."),
    section("Running out in the next 30 days", table([{ label: "What", get: (i) => i.title }, { label: "Client", get: (i) => i.client_name }, { label: "Date", get: (i) => day(i.expires) }, { label: "Left", get: (i) => left(i.days_left) }],
      r.items, { onRow: (i) => openClient(i.client_id), empty: "Nothing runs out in the next 30 days." }))];
}

async function clientsTab({ params }) {
  if (params.id) return clientPage(params.id);
  const p = { status: params.status || "", type: params.type || "", q: params.q || "" }, qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v)).toString();
  let { clients } = await api("GET", scoped("clients" + (qs ? "?" + qs : "")));
  if (params.gaps) clients = clients.filter((c) => c.missing > 0);
  return [head("Clients", searchBox(p.q, "Name or licence number"), pick("status", Object.entries(STATUS).map(([k, [t]]) => [k, t]), p.status, "Every status"),
      pick("type", [["company", "Companies"], ["individual", "Individuals"]], p.type, "Companies and people"), params.gaps && btn("Show all", () => setParams({ gaps: "" }), "ghost"),
      writer() && btn("New client", () => editClient(), "gold")),
    params.gaps && note("Live clients with documents still missing. Open one and press Upload link to ask for them."),
    table([{ label: "Client", get: (c) => $("span", {}, c.name, c.trade_name && c.trade_name !== c.name && $("small", { textContent: ` ${c.trade_name}` })) }, { label: "Entity", get: (c) => etag(c.entity) },
      { label: "Status", get: (c) => status(c.status) }, { label: "KYC", get: (c) => (c.status === "closed" ? "" : kycTag(c)) }, { label: "Licence expires", get: (c) => day(c.licence_expiry) },
      { label: "Missing", get: (c) => (c.missing ? tag(`${c.missing} documents`, "gold") : "") }, { label: "Manager", get: (c) => person(c.owner_id) }], clients,
      { onRow: (c) => setParams({ id: c.id }), empty: Object.values(p).some(Boolean) || params.gaps ? "Nothing matches." : "No clients yet. Add one with New client, drop a trade licence on the Overview, or win a sale: the Desk proposes opening the file." })];
}

async function renewalsTab({ params }) {
  const n = +params.days || 90, r = await api("GET", scoped(`client-renewals?days=${n}`)), w = writer();
  const renew = (i) => ask(`Renewed: ${i.title}`, [{ key: "expires", label: "New expiry date", type: "date", hint: "Leave empty to just mark it renewed without a new date" }],
    (v) => api("POST", `client-renewals/${i.id}/renew`, v.expires ? { expires: v.expires } : {}), { save: "Save" });
  return [head("Renewals", pick("days", [["30", "Next 30 days"], ["60", "Next 60 days"], ["180", "Next 6 months"], ["365", "Next year"]], params.days, "Next 90 days")),
    tiles([{ label: "Expired", value: r.counts.expired, tone: r.counts.expired ? "red" : "" }, { label: "This week", value: r.counts.week, tone: r.counts.week ? "red" : "" },
      { label: "This month", value: r.counts.month, tone: r.counts.month ? "gold" : "" }, { label: "In 1 to 2 months", value: r.counts.two_months }]),
    note("At 60, 30 and 7 days before a date the Renewals agent adds a task and drafts a reminder to the client in Approvals; a licence also gets the renewal checklist."),
    table([{ label: "What", get: (i) => i.title }, { label: "Client", get: (i) => i.client_name }, { label: "Entity", get: (i) => etag(i.entity) }, { label: "Reference", get: (i) => i.reference || "" },
      { label: "Date", get: (i) => day(i.expires) }, { label: "Left", get: (i) => left(i.days_left) },
      { label: "", get: (i) => w && btn("Renewed", (e) => { e.stopPropagation(); renew(i); }, "ghost small") }], r.items,
      { onRow: (i) => openClient(i.client_id), empty: `Nothing runs out in the next ${n} days.` })];
}

async function kycTab({ params }) {
  const { clients } = await api("GET", scoped("clients")), soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const live = clients.filter((c) => ["onboarding", "active"].includes(c.status));
  const due = live.filter((c) => (c.kyc_status !== "approved" && c.kyc_status !== "declined") || (c.kyc_next && c.kyc_next <= soon));
  const rows = params.all ? live : due;
  return [head("KYC", params.all ? btn("Only what is due", () => setParams({ all: "" }), "ghost") : btn("Every live client", () => setParams({ all: "1" }), "ghost")),
    note("Every live client needs a completed KYC with a risk rating. Reviews come back every 3 years for low risk, 2 for medium and 1 for high; the KYC agent adds a task 14 days before."),
    table([{ label: "Client", get: (c) => c.name }, { label: "Entity", get: (c) => etag(c.entity) }, { label: "KYC", get: kycTag }, { label: "Risk", get: (c) => (c.risk ? label(c.risk) : "") },
      { label: "Next review", get: (c) => (c.kyc_next ? $("span", {}, day(c.kyc_next), c.kyc_next < today() && [" ", tag("Overdue", "late")]) : "") }], rows,
      { onRow: (c) => openClient(c.id), empty: params.all ? "No live clients yet." : "Nothing is due. Every live client has a current KYC review." })];
}

async function partnersTab({ params }) {
  const k = params.kind || "", { "service-partners": items } = await api("GET", scoped(`service-partners${k ? "?kind=" + k : ""}`));
  const edit = (p) => ask(p ? `Change: ${p.name}` : "New partner", [...(p ? [] : entityField()), { key: "name", label: "Name", value: p?.name, required: true },
    { key: "kind", label: "Kind", options: opts(PARTNER_KINDS), value: p?.kind || "other" }, { key: "jurisdiction", label: "Where", value: p?.jurisdiction },
    { key: "services", label: "What they do for us", type: "textarea", value: p?.services, rows: 2 }, { key: "terms", label: "Terms and fees", type: "textarea", value: p?.terms, rows: 2 },
    { key: "contact_name", label: "Contact person", value: p?.contact_name }, { key: "email", label: "Email", type: "email", value: p?.email }, { key: "phone", label: "Phone", value: p?.phone },
    { key: "website", label: "Website", value: p?.website }, { key: "status", label: "Status", options: opts(["active", "paused"]), value: p?.status || "active" }, { key: "notes", label: "Notes", type: "textarea", value: p?.notes }],
    (v) => (p ? api("PATCH", `service-partners/${p.id}`, v) : api("POST", "service-partners", v)), { wide: true });
  return [head("Partners", pick("kind", PARTNER_KINDS.map((x) => [x, label(x)]), k, "Every kind"), writer() && btn("New partner", () => edit(), "gold")),
    table([{ label: "Name", get: (p) => p.name }, { label: "Kind", get: (p) => label(p.kind) }, { label: "Where", get: (p) => p.jurisdiction || "" }, { label: "Entity", get: (p) => etag(p.entity) },
      { label: "Contact", get: (p) => [p.contact_name, p.email].filter(Boolean).join(" · ") }, { label: "", get: (p) => (p.status === "paused" ? tag("Paused") : "") }], items,
      { onRow: writer() ? edit : null, empty: k ? "Nothing matches." : "No partners yet. Add the free zones, banks, PRO agents and typing centres you work with." })];
}

async function checklistsTab() {
  const { playbooks, missing } = await api("GET", "client-playbooks"), boss = can("owner", "manager");
  return [head("Checklists", boss && missing.length > 0 && btn(`Add the standard checklists (${missing.length})`, act(async () => { const r = await api("POST", "client-playbooks", {}); toast(`Added: ${r.added.join(", ") || "nothing new"}.`); }), "gold")),
    note("A checklist turns into dated tasks on a client when it starts. A won sale starts one by itself once its proposal is approved; start one by hand from a client's sheet."),
    ...playbooks.map((p) => section(`${p.name} · ${ENTITY[p.entity]}`, p.about && note(p.about),
      table([{ label: "Step", get: (x) => x.title }, { label: "Day", get: (x) => String(x.offset_days ?? 0), num: true }, { label: "Who", get: (x) => x.role || "" }], p.steps))),
    !playbooks.length && note(boss ? "No checklists yet. Add the standard ones: new company setup, residence visa, licence renewal, trade client onboarding." : "No checklists yet. An owner or manager can add the standard ones.")];
}

export default { id: "clients", label: "Clients", group: "Departments", area: "clients", tabs: {
  Overview: overview, Clients: clientsTab, Renewals: renewalsTab, KYC: kycTab, Delivery: pipelineView({ area: "clients", title: "Delivery" }), Partners: partnersTab, Checklists: checklistsTab,
} };
