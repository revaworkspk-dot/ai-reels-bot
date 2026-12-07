// One place for the firm's public details and the enquiry link.
export const SITE = {
  name: "Shortlist",
  legal: "Shortlist Consultancy FZE",
  phone: "+971 50 566 3645",
  whatsapp: "https://wa.me/971505663645",
  form: "https://form.jotform.com/263401134378049",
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
