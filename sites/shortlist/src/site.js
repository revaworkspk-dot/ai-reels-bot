// One place for the firm's public details and the enquiry link.
export const SITE = {
  name: "Shortlist",
  legal: "Shortlist Consultancy FZE",
  phone: "+971 50 566 3645",          // the published phone number (Google listing, schema, legal pages)
  waPhone: "+971 50 566 3645",        // lead WhatsApp = the Meta number with the Desk bot (owner, 21 Dec 2026, decision 266; was 052 845 5919, decision 258)
  waText: "Hey Shortlist, I am looking to use your Dubai expertise, please connect me to an advisor immediately", // the pre-filled message on every lead WhatsApp link (owner, 20 Dec 2026)
  whatsapp: "https://wa.me/971505663645?text=Hey%20Shortlist%2C%20I%20am%20looking%20to%20use%20your%20Dubai%20expertise%2C%20please%20connect%20me%20to%20an%20advisor%20immediately",
  form: "https://form.jotform.com/263401134378049",
  atc: "https://atc.shortlist.ae/",
  desk: "https://desk.shortlist.ae/", // team sign-in (the ERP). Shown in the top strip only when deskLive is true.
  deskLive: true,
  email: "enquiries@shortlist.ae",
  // Public profiles of the firm (Instagram, LinkedIn, YouTube, Facebook). Listed as sameAs in the structured data.
  social: [
    "https://www.linkedin.com/company/shortlist-consultancy-fze/",
    "https://www.instagram.com/shortlist.consultancy/",
    "https://www.facebook.com/shortlist.consultancyuae/",
  ],  // YouTube joins later (owner, 15 Dec)
  // Named people (decision 248). A guide shows "Reviewed by" only when its front matter says reviewed_by: <id>,
  // set when the person has actually read it (Discord: ✅ Reviewed by Sara on the "Article published" notice).
  people: {
    sara: { name: "Sara Fahad", role: "Director", linkedin: "https://www.linkedin.com/in/sara-fahad-sc" },
  },
  // Office address shown on the site, in search engines and on Google Maps (owner, 20 Dec 2026, decision 250). Use it identically everywhere.
  address: { street: "Office No. 304-17, 3rd Floor, Jumeirah Bay, X2 Tower, Plot No. JLT-PH2-X2A, Jumeirah Lakes Towers (JLT)", locality: "Dubai", country: "AE", short: "X2 Tower, JLT, Dubai", unit: "Office 304-17, 3rd Floor, Jumeirah Bay X2 Tower" },
  // Registered office on the trade licence (owner, 24 Dec 2026, decision 300): shown as "Registered office" beside the JLT office.
  registered: { street: "Al Shmookh Business Center, One UAQ, UAQ Free Trade Zone", locality: "Umm Al Quwain", country: "AE", short: "One UAQ, Umm Al Quwain" },
};
// Enquiry link tagged with the page it was clicked on, so the lead's source is recorded.
export const enquiry = (page) => `${SITE.form}?utm_source=website&utm_content=${encodeURIComponent(page)}`;
export const NAV = [
  { href: "/setup/", label: "Business setup" },
  { href: "/structuring/", label: "Structuring" },
  { href: "/wills-succession/", label: "Wills & succession" },
  { href: "/compliance/", label: "Compliance" },
  { href: "/guides/", label: "Guides" },
  { href: "/about/", label: "About" },
];
// Film still behind each section's page heading (frames of the home film; credits in stock/credits.json).
export const STILLS = { setup: "setup", structuring: "structuring", compliance: "compliance", "wills-succession": "succession",
  "africa-trade-connect": "reach", about: "city", "who-we-help": "city", guides: "place", contact: "place", "find-your-structure": "place" };
export const stillFor = (path) => { const k = STILLS[path.split("/").filter(Boolean)[0]]; return k ? `/media/still-${k}.jpg` : null; };
export const FOOT = [
  { h: "Start", links: [["/setup/", "Business setup"], ["/setup/mainland/", "Mainland company"], ["/setup/free-zone/", "Free-zone company"], ["/setup/offshore/", "Offshore company"], ["/setup/golden-visa/", "Golden visa"], ["/setup/bank-account/", "Business bank account"]] },
  { h: "Protect", links: [["/structuring/", "Structuring"], ["/structuring/difc-adgm/", "DIFC and ADGM structures"], ["/structuring/corporate-structuring/", "Holding companies"], ["/structuring/private-client/", "Private client"], ["/structuring/venture-readiness/", "Venture readiness"], ["/wills-succession/", "Wills and succession"], ["/wills-succession/will-or-foundation/", "Will or foundation"]] },
  { h: "Maintain", links: [["/compliance/", "Compliance"], ["/compliance/tax-regulatory/", "Corporate tax and VAT"], ["/compliance/accounting/", "Accounting and reporting"], ["/compliance/governance/", "Governance and renewals"], ["/guides/", "Guides"]] },
  { h: "Firm", links: [["/about/", "About"], ["/who-we-help/", "Who we help"], ["/find-your-structure/", "Find your structure"], ["/contact/", "Contact"]] },
];

// Which subjects each service page covers: drives "Guides on this" on service pages and "How Shortlist helps" at the
// end of each guide (SEO audit 15 Dec 2026: service pages and guides link both ways). More specific pages first.
export const SERVICE_TOPICS = [
  ["/structuring/difc-adgm/", ["difc", "adgm", "foundation", "prescribed company", "spv", "special purpose", "trust"]],
  ["/wills-succession/difc-wills/", ["difc will", "difc wills", "guardian", "probate"]],
  ["/wills-succession/adgm-wills/", ["adgm will", "adgm wills"]],
  ["/wills-succession/will-or-foundation/", ["will or foundation", "succession structure"]],
  ["/setup/golden-visa/", ["golden visa", "visa", "residence", "residency"]],
  ["/setup/bank-account/", ["bank account", "bank", "passkey", "payment"]],
  ["/setup/offshore/", ["offshore"]],
  ["/setup/mainland/", ["mainland", "foreign ownership", "local partner"]],
  ["/wills-succession/", ["will", "wills", "succession", "inheritance", "estate"]],
  ["/structuring/private-client/", ["family", "wealth", "family office"]],
  ["/structuring/corporate-structuring/", ["holding", "restructur*", "redomicil*", "own property", "property spv"]],
  ["/structuring/venture-readiness/", ["investor", "raise capital", "raise funding", "venture", "startup", "start-up"]],
  ["/compliance/tax-regulatory/", ["corporate tax", "vat", "substance", "aml", "e-invoicing", "tax", "central bank"]],
  ["/compliance/accounting/", ["accounting records", "bookkeeping", "accounts", "audit"]],
  ["/setup/free-zone/", ["free zone", "free-zone", "jafza", "saif", "rakez", "dmcc", "ifza", "chamber", "exporters"]],
  ["/setup/", ["licence", "license", "brokerage", "setup", "set up", "company"]],
];
// Pages built outside the pages collection, for the "How Shortlist helps" line.
export const FIXED_PAGES = {
  "/setup/": { title: "UAE business setup: mainland and free zone", description: "How to set up a company in the UAE: mainland or free zone, what each allows, the steps, the documents and what happens after the licence." },
};
const words = (g) => `${g.data.title} ${g.data.description} ${g.data.topic} ${g.data.lesson}`.toLowerCase();
// Whole words only (a plural "s" allowed), so "tax" does not match "taxi"; a word ending in * is a stem ("restructur*").
const hit = (text, w) => {
  const stem = w.endsWith("*"), core = (stem ? w.slice(0, -1) : w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z])${core}${stem ? "" : "s?([^a-z]|$)"}`).test(text);
};
// Guides that belong on a service page: they link to it (or to a page under it), or their subject matches it.
export const guidesFor = (path, guides, limit = 6) => {
  const own = SERVICE_TOPICS.find(([p]) => p === path);
  const score = (g) => (g.body?.includes(`](${path}`) ? 10 : 0) + (own ? own[1].filter((w) => hit(words(g), w)).length : 0);
  return guides.map((g) => [score(g), g]).filter(([s]) => s > 0)
    .sort((a, b) => b[0] - a[0] || +b[1].data.updated - +a[1].data.updated).slice(0, limit).map(([, g]) => g);
};
// The one service page a guide should send readers to.
export const serviceFor = (g) => {
  const text = words(g);
  let best = null, top = 0;
  for (const [p, ws] of SERVICE_TOPICS) {
    const n = ws.filter((w) => hit(text, w)).length;
    // the DIFC and ADGM page wins a tie: the site's priority subject (owner, 15 Dec 2026)
    const s = n * (p === "/setup/" ? 0.5 : 1) + (g.body?.includes(`](${p}`) ? 2 : 0) + (n && p === "/structuring/difc-adgm/" ? 1.5 : 0);
    if (s > top) { best = p; top = s; }
  }
  return best;
};
