# Translation brief: Brick & Mortar Global post ideas

You are adapting a list of social-media post ideas about buying property in the UAE into ONE target language
(named in your task). The English source is in `src/c01.md` ... `src/c10.md` (100 numbered ideas each, about
1,000 in all; a later `src/c11.md` may be added). Write your result to `out/<code>/c01.md` ... with the SAME file
names. All paths are under /tmp/claude-0/s/542258787322/scratchpad/tr/ .

## Line format (must survive exactly)
Source line:  `12. **Carousel** · 🌆 Headline words for the image → *Call to action*`
- Keep the number, the dot, `**Still**` or `**Carousel**` (these two words stay in English, unchanged), the ` · `
  separator, the ` → ` arrow and the `*...*` around the call to action.
- Translate the headline and the call to action. Keep every emoji where it is (or in the natural place).
- Keep `⚠️` on every line that has it, and translate the note after it ("check before posting", "check DLD ...").
  Never drop a ⚠️ note and never add a fact, figure, price, yield, law or date that is not in the source line.
- `(source: ...)` notes stay, translated, with the body's name unchanged.
- Heading lines (`## 3. ...`, `### ...`) are translated too; keep the `##`/`###` and the section number.
- One output line per source line, same order. No extra lines, no comments, no blank lines needed.

## Keep unchanged, in Latin letters and Western digits (0-9)
- All numbers and figures exactly as in the source: 4%, AED 2 million (you may write "2 million" in words of your
  language but keep the digit 2 and "AED"), Law No. 8 of 2007, Law No. 7 of 2006, 60/40, 1%, E311, 2040, 1BR/2BR
  (you may write the local word for bedroom but keep the digit).
- Official names and terms people search for: DLD, RERA, Ejari, Oqood, Dubai REST, ICP, GDRFA, DET, CBUAE, EIBOR,
  FTA, DEWA, RTA, KHDA, ADEK, ADREC, DIFC, SPA, MOU, NOC, EOI, IRR, XIRR, ROI, NPV, NOI, REIT, LTV, Golden Visa,
  Trakheesi, Form A / Form B / Form F, Dubai 2040 Urban Master Plan. You may add a short gloss in your language
  the first time a term is explained, but the Latin term must stay in the line.
- Place and community names (Dubai Marina, JVC, Business Bay, Al Reem ...): use the form readers of your
  language really use on social media. If unsure, keep the Latin name. (Arabic and Persian: use the usual
  Arabic-script name where one is standard, otherwise Latin.)

## Voice
- Native social-media voice of your language: short, energetic, friendly, plenty of emoji. NOT word for word.
  A reader should not be able to tell it was translated. Use the everyday register real people post in
  (English property words mixed in are fine where your language does that naturally).
- Polite "you" form normal for brand pages in your language.
- Never promise returns. "Guaranteed", "sure profit" stay only as red-flag warnings, as in the source.
- UAE-safe: nothing political, nothing about religion beyond the source wording, no jokes about any nationality,
  community or area.

## Adapt the audience (important)
The English list was written for Pakistanis living in the UAE. Your version is for the audience named in your
task. So wherever a line is specific to Pakistan or Pakistanis (🇵🇰, "Pakistanis", "desi", "ammi", PKR,
Lahore / Karachi / Islamabad, Pakistan Day, cricket, "committee (BC)", PSX, National Savings / CDNS, Karama as
the area every Pakistani knows, "Main sirf dekhne aaya tha"):
- swap in the natural equivalent for YOUR audience (their flag, home country or region, currency, home cities,
  food, family words, a sport or habit that truly fits) - only everyday cultural details, never a fact, rule or
  figure;
- a home-country financial product becomes "savings schemes back home ⚠️ check before quoting any rate";
- where there is no natural equivalent, make the line a general one for expats in the UAE;
- if your audience spans several countries, do not pin it to one country: say "back home".
Lines that are about the UAE itself stay about the UAE.

## How to work
1. Read this brief, then do the files in order c01 -> c10. Read one source file, write its output file with the
   Write tool (the full 100 ideas plus its heading lines), then go to the next. Do not stop early: all files.
2. After each file run:  `python3 /tmp/claude-0/s/542258787322/scratchpad/tr/check.py <code> c01`
   (with your code and that file). Fix every ERROR it prints. WARN lines are for you to look at once: fix them
   if a figure or note really went missing.
3. When all files pass, run `python3 /tmp/claude-0/s/542258787322/scratchpad/tr/check.py <code>` (no file name)
   for the whole set and fix what is left.
4. Final reply: one short paragraph - files done, the check's last line, and up to 5 terms you were unsure how
   to render (with what you chose). Nothing else.
Do not edit anything in the git repository and do not touch other languages' folders.

## Files c11 and c12 (added later: "Questions people type into Google")
These lines start with a real search phrase in quotes, e.g. `❓ "Can I buy property in Dubai on a tourist visa?"`.
- Write the quoted phrase the way people who speak YOUR language would actually type that question into Google
  (natural search wording, not a literal translation). Keep the quotes.
- Where the phrase names Pakistan / Pakistanis / rupees / lakhs / FBR / State Bank of Pakistan, use your audience's
  own country, currency unit and tax or central-bank body ONLY if your audience is one country and you are sure of
  the body's name; otherwise say "back home" / "your home country's tax office". Keep the ⚠️ note.
- Everything else in this brief applies unchanged. Do both files, run the check on each, then the whole-set check.
