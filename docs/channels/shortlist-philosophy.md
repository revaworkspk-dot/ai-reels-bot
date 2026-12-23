# Shortlist brand philosophy (decision 273)

Owner's pick, 22 Dec 2026 (quiz): the name carries two meanings together, with a third as the tone.

> **The right structure. Kept in order.**

## 1. Before: we do the shortlisting (judgement)

The UAE offers dozens of ways to set up: 40+ free zones, the mainland, DIFC, ADGM, foundations, SPVs, holding
companies. Most firms show the whole menu, or sell what they sell most. A shortlist is what is left after someone who
knows the ground has crossed out everything that will not work for this client: what the business does, who owns it,
which bank will say yes, where the family lives. The client chooses from two or three options and sees the reasons.

- We never lead with a price list. We lead with "for you it is one of these two, and here is why the third is wrong."
- Every option comes with its cost, its timeline and its catch.
- We show the crossing out, not just the answer: the reasons are the service.

## 2. After: a list kept short (nothing left hanging)

Most firms sell a licence and then the list grows: a missed renewal, a stale UBO register, a tax return due, a will
never signed, a visa about to lapse. Our job is to keep that list short, every date tracked and every loose end
closed, year after year. A client who asks "what's open?" gets a short answer.

- The full stop in the **Shortlist.** tab means exactly this: settled, done, closed.
- Promises we can keep and show: dates tracked in the Desk, reminders before they fall due, a short open-items
  summary for the client.

## 3. The tone: short lists, done properly

Fewer steps, fewer documents, fewer surprises, each done right. This is already the look (white paper, one red,
nothing extra) and the "Four steps, in this order" on the home page. It is a style inside 1 and 2, not a third claim.

## What we do not say

- Not "exclusive", "by invitation" or "we choose our clients" (the shortlisted-client reading was set aside as
  clichéd and at odds with reels that invite people in). The "one adviser who knows your file" promise stays.
- No tagline promises an approval, a visa, a bank account or a return (persona rule).
- "Shortlist" is an idea, not a word to force into page titles, headlines or narration. Puns are rare and earned.
- Not a comparison site: "curated options" always comes with the adviser's reasons.

## Where it feeds in

Done 22 Dec on the owner's go: the bible (section "The guiding idea"), the About page (live on shortlist.ae), the
persona phrases and the two reel series `3 REAL OPTIONS` and `THIS YEAR'S LIST` (Roman Urdu `3 RAASTE` and `IS SAAL KI LIST` until decision 293) in `channels/shortlist/formats.json`.
Still proposals: the home page tagline and the client-experience items.

| Place | Proposed change |
|---|---|
| `channels/shortlist/bible.md` | A short "What Shortlist means" section: options come with reasons; reels about obligations end with what to keep in order. |
| `channels/shortlist/persona.md` | Add to "Phrases we like": "Here are your real options." / "Keep this on your list." / "Nothing left hanging." |
| About page (`sites/shortlist/src/content/pages/about.json`) | A block "Why the name": the two meanings in two short paragraphs; hero could become "The right structure. Kept in order." |
| Home page (`sites/shortlist/src/pages/index.astro`) | Keep "Most firms sell you a licence. The work starts after it." (it is meaning 2); optionally add the tagline to the band. |
| Reel series (`channels/shortlist/formats.json`) | "3 raaste" (three real options, who each is for, the catch) and "Is saal ki list" (the dates and documents to keep in order this year). |
| Client experience | A one-page written shortlist at the first meeting; a quarterly open-items note (the Desk already tracks the dates). |
