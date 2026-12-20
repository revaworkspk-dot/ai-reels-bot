// llms.txt: a plain-text map of the site for AI assistants (https://llmstxt.org). Built from the same content as the pages.
import { getCollection } from "astro:content";
import { SITE } from "../site.js";
const SKIP = new Set(["privacy-policy", "terms-of-use", "data-deletion"]);
export async function GET({ site }) {
  const base = site.href.replace(/\/$/, "");
  const pages = (await getCollection("pages")).filter((p) => !SKIP.has(p.data.path)).sort((a, b) => a.data.path.localeCompare(b.data.path));
  const guides = (await getCollection("guides")).sort((a, b) => +b.data.updated - +a.data.updated);
  const line = (url, name, note) => `- [${name}](${base}/${url}): ${note}`;
  const txt = `# Shortlist

> Shortlist (${SITE.legal}) is a licensed corporate service provider in Dubai, United Arab Emirates. Its focus is DIFC and ADGM structures: foundations, prescribed companies, SPVs and trust arrangements, with succession planning and DIFC and ADGM wills. It also sets up UAE companies (mainland, free zone and offshore) and keeps them compliant (corporate tax, VAT, accounting, renewals). It is not a law firm: where legal advice or drafting is needed, it works with qualified counsel.

## Key facts

- Legal name: ${SITE.legal}
- What it is: a licensed corporate service provider, not a law firm and not a trustee
- Based in: Dubai, United Arab Emirates. Serves clients across the UAE and abroad.
- Experience: built on more than 17 years of UAE corporate services; much of its work now sits in DIFC and ADGM
- Services: DIFC and ADGM foundations, DIFC prescribed companies, ADGM SPVs, trust arrangements (with licensed trustees and counsel), succession planning, UAE company setup (mainland, free zone, offshore), business bank accounts, golden visa, holding and corporate structuring, private client and family advisory, venture readiness, corporate tax and VAT, accounting and reporting, governance and renewals, DIFC and ADGM wills, will-or-foundation succession planning, family governance
- Also runs: Africa Trade Connect (${SITE.atc}), which introduces African importers who need long-tenor letters of credit to trade finance partners. Shortlist acts as an introducer only.
- Published government fees (checked December 2026, indicative): DIFC foundation USD 350 to set up (registration nil, licence USD 350) and USD 650 a year (licence renewal USD 350 + confirmation statement USD 300); DIFC prescribed company USD 1,100 to set up (registration USD 100 + licence USD 1,000) and USD 1,300 a year; ADGM foundation USD 1,000 to set up and USD 500 a year; ADGM SPV USD 1,900 and USD 1,400 a year; ADGM Restricted Scope Company status USD 3,100 extra; DIFC Courts Full Will AED 10,000 single or AED 15,000 mirror, including the probate order; ADGM Courts non-Muslim will notarisation AED 950 + USD 100; ADGM establishment card AED 1,127.27 and 2-year employment visa from AED 3,237.39 (ADGM Government Services, VAT included). Shortlist's own fee is agreed case by case in writing. Details: ${base}/structuring/difc-adgm/
- Contact: WhatsApp ${SITE.waPhone}, call ${SITE.phone}, ${SITE.email}. Replies the same working day.
- Website: ${base}/${SITE.social.length ? `\n- Profiles: ${SITE.social.join(", ")}` : ""}

## Services

${pages.map((p) => line(`${p.data.path}/`, p.data.seo_title || p.data.title, p.data.description)).join("\n")}
${line("setup/", "UAE business setup: mainland and free zone", "How to set up a company in the UAE: mainland or free zone, the steps, the documents and what happens after the licence.")}
${line("find-your-structure/", "Find your structure", "A short questionnaire that suggests which UAE structures fit a founder or family.")}

## Guides

${guides.map((g) => line(`guides/${g.id}/`, g.data.title, `${g.data.lesson} (updated ${g.data.updated.toISOString().slice(0, 10)})`)).join("\n")}

## Optional

${line("contact/", "Contact", "Enquiry form, WhatsApp and email.")}
${line("privacy-policy/", "Privacy policy", "How personal information is handled.")}
`;
  return new Response(txt, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
