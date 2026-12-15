// One place for the firm's public details and the enquiry link.
export const SITE = {
  name: "Shortlist",
  legal: "Shortlist Consultancy FZE",
  phone: "+971 50 566 3645",
  whatsapp: "https://wa.me/971505663645",
  form: "https://form.jotform.com/263401134378049",
  atc: "https://atc.shortlist.ae/",
  desk: "https://desk.shortlist.ae/", // team sign-in (the ERP). Shown in the top strip only when deskLive is true.
  deskLive: true,
  email: "enquiries@shortlist.ae",
  // Public profiles of the firm (Instagram, LinkedIn, YouTube, Facebook). Listed as sameAs in the structured data.
  social: [],
  // Office address shown on the site, in search engines and on Google Maps (owner, 15 Dec 2026). Use it identically everywhere.
  address: { street: "IH-00-01-03-OF-05, Level 3, Innovation One, Dubai International Financial Centre (DIFC)", locality: "Dubai", country: "AE", short: "Innovation One, DIFC, Dubai", unit: "Level 3, IH-00-01-03-OF-05" },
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
