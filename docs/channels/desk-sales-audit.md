# Desk Sales module: usability audit and fixes (28 Dec 2026)

Why: the owner said on 28 Dec that Sales could not be worked. Their four points: there is no outcome and no Save button; a lead
should open its WhatsApp chat; each lead needs a clear current step and next step; make the whole module usable. About 200 Pakistan
WhatsApp chats came in from Meta click-to-WhatsApp ads. Advisers have to sort them fast: hot, follow up, nurture, or close as a job
or visa seeker. The lead AI is off (decision 290), so every lead gets one written acknowledgement and then waits for a person.

What was audited: every Sales screen and flow in `erp/` (Pipeline board and record sheet, Follow-ups, WhatsApp, Messages, Reports,
Contacts), the three pipelines (ATC, Shortlist sales, Shortlist delivery), stages, tasks and next steps, notes, the WhatsApp thread,
source and ad attribution, and the lead score. No lead data was looked at: sample records only.

Severity: **S1** blocks the work, **S2** slows it a lot or causes mistakes, **S3** friction.

## Findings

| # | Problem (before) | Sev | Fix (now) |
|---|---|---|---|
| 1 | **No outcome or disposition anywhere.** A person could move a stage, edit fields or add a note, each in its own pop-up, but could not record "hot / follow up / not a fit". You could not tell which of the 200 chats had been looked at. | S1 | An **Outcome** panel on every lead: Hot (call today), Follow up, Nurture, No answer, Not a fit (job or visa seeker), Won, Lost (with a reason). One choice, an optional note, then the next step and its date, already filled in from the outcome. One **Save** button. Stored on the deal as `data.outcome` and written to the history. |
| 2 | **No visible Save and no saved / unsaved feedback.** Changes happened in pop-ups that closed by themselves, and nothing said what had been saved. | S1 | Save sits under the panel, with a status beside it the whole time: "No outcome yet", then "Not saved yet" (amber) after any change, then "Saved 28 Dec, 14:02 by Sara: note". Ctrl+Enter saves. Leaving the screen with unsaved changes asks first, and so does closing the tab (`state.dirty`, `app.js`). |
| 3 | **The WhatsApp chat was on a different screen from the lead.** The record sheet in Pipeline had no messages. The chat was in Sales > WhatsApp, and the link back was plain text at the bottom. | S1 | The lead sheet shows the **whole WhatsApp chat** beside the outcome, newest at the bottom, with a **reply box** (Ctrl+Enter sends; sending takes the chat). It also shows whether the 24-hour window is open and roughly how long is left, who has the chat, and Call / Open in my WhatsApp links. In Sales > WhatsApp, a chat now opens its lead. |
| 4 | **No clear current step or next step.** The stage was a small tag and "Next step" was one line among many facts. Nothing showed the steps of the pipeline, what comes after this one, or that a date had passed. | S1 | A **stage bar** across the top: every step, finished ones ticked, the current one highlighted, a closed lead marked Lost or Won. Under it: "Step 2 of 7: Contacted · Next step: Call today (due today / late) · Then: Qualified". |
| 5 | **No single obvious action.** The sheet had seven buttons of equal weight (Move, Edit, Details, Add note, Write a message, Score…). | S2 | **One main button** that changes with the lead: "Reply on WhatsApp" when they wrote last and WhatsApp allows a reply; "Call them, then set the outcome" when their 24 hours are over; "Set the outcome" when nobody has decided yet; "Done: <next step>" when it is due; otherwise "Move to <next stage>". The server works it out (`primaryFor`), so it can be tested. The other actions are small buttons in one row. |
| 6 | **No list made for sorting leads.** The Pipeline was a kanban board: about 200 cards in "New enquiry", no search, no filter, nothing showing who wrote last. Follow-ups only covered stale or overdue deals. | S1 | A new **Leads** tab, now the first tab in Sales. **Views** with counts: All open, Waiting for a reply, Due or late, Not decided, Hot, Follow up, Nurture, No answer, Mine, Closed in the last 30 days. **Filters** for source (Meta ad, WhatsApp, website, referral), stage and sort (newest, hot first, due first, quiet longest). **Search** by name, number ending or words. Each row shows what the person last said, the ad, the stage, the next step with its due tag, the owner and the time. A red bar on the left marks chats waiting for us. |
| 7 | **Sorting took many clicks per lead** (open the record, Move, a pop-up, Save, Back). | S1 | **One-tap outcomes on every row**: Hot / Follow up / Nurture / No answer / Not a fit, with their default next steps. **Keys**: j / k move, Enter opens, h / f / n / a / x set the outcome, / jumps to search. After a tap the list redraws and the cursor moves to the next lead. |
| 8 | Closing a job or visa seeker meant picking "Lost" in a stage list and typing the reason each time. ATC has no "Lost" stage. | S2 | "Not a fit" closes the lead at the pipeline's own closing stage: Shortlist sales "Lost", ATC "Declined". The reason "Not a fit: job or visa seeker" is filled in. Any open outcome reopens a closed lead at the stage it was at before. |
| 9 | The automatic tasks "Reply on WhatsApp to…" and "Reply to the new lead…" stayed open after someone had dealt with the lead. Task lists filled up with work that was already done. | S2 | Saving an outcome marks those Desk-made reminders as done. Tasks people made themselves are not touched. |
| 10 | A chat nobody had taken stayed "waiting for a person" even after an adviser worked the lead. Other advisers kept getting alerts. | S2 | Saving an open outcome (or replying) takes the chat for that person. Whoever works a lead with no owner first becomes its owner. |
| 11 | Ad attribution was hard to see: the deal's source was turned into lower case ("whatsapp ad: start your uae company"). The ad id and link were only in alerts. | S3 | The sheet shows "Came from: Meta ad: Start your UAE company · ad <id>" with a "See the ad" link. The list keeps the ad headline's own capital letters and can filter to Meta ads. |
| 12 | The list showed the automatic acknowledgement as the "last message", so every chat looked the same. | S2 | The list shows the last thing a person said (theirs, or a staff reply), never the automatic acknowledgement. |
| 13 | The WhatsApp screen still explained the AI flow ("The AI answers them at once") although the AI has been off since 22 Dec (decision 290). It counted "AI answering" chats. | S3 | The words follow the setting: with the AI off they describe the acknowledgement and the Leads list. The tile shows "Taken by a person". "What the AI says" only appears when the AI is on. |
| 14 | Leads whose 24-hour window had closed could not be reached again from the Desk: free text is refused and there was no template. | S2 | **"Follow up unanswered chats"** on the Leads list (owners and managers): see "Follow-up template" below. |
| 15 | Each record sheet was a long page of facts, with the full history open at the top. | S3 | History is folded ("History (12)"). The sheet reads in order: stage bar, main action, outcome, about, tasks, documents, history. On a phone the chat comes first and the outcome right after it. Everything works at 390 px wide. |
| 16 | The Pipeline board cards did not show the outcome. | S3 | Cards show the outcome ("Hot - call today") with the overdue and score tags. Opening a card opens the same lead sheet. |

Kept as they were: the Pipeline board, Follow-ups, Messages (templates, wa.me / mailto links), Reports and Contacts all still work.
The record sheet of the delivery pipeline (Clients) gets the stage bar but no outcomes, because outcomes are for sales only.

## Follow-up template for unanswered chats

- Who gets it: WhatsApp leads of Shortlist who received only the automatic acknowledgement. That means no staff reply, nobody took
  the chat ("I'll take it"), their last message was more than 24 hours ago, the deal is still open, they did not say "stop", and they
  have not had the follow-up before.
- The button first shows the count, the template and an estimated cost from Meta's Marketing rates by country code (Pakistan about
  US$ 0.047 each; owners can change the table with the setting `whatsapp.followup_cost`). Nothing is sent until a person presses
  "Send to N". The server also checks that N is still the real count, so a list that changed in the meantime is refused.
- Template name: the Desk setting `whatsapp.template.lead_followup`, default `shortlist_lead_followup`. The language is set in
  `whatsapp.template_lang.lead_followup`, default `en`. Owners change both in Sales > WhatsApp > Follow-up template. {{1}} is the
  first name, or "there" when the WhatsApp name is not a usable first name.
- The answers come back as quick-reply payloads `fu:month` / `fu:soon` / `fu:exploring`, and are saved on the deal as history and score:
  - "This month": score 85, outcome Interested (call today), a task, and the advisers are alerted.
  - "In 1-3 months": score 60, outcome Call again later, in 14 days.
  - "Just exploring": score 25, outcome Not now, in 30 days.
  The person gets a short thank-you, which is free because they just wrote, and not a second acknowledgement.
- Not sent from here: the owner sends once Meta has approved the template.

## Plain-language pass (28 Dec, same day)

The owner asked for a second pass so that anyone, including a first-day staff member, understands the Leads screens without
training: fewer buttons, plain words, one thing to do at a time. The table above keeps the first pass; this pass changed:

| Before | Now |
|---|---|
| Outcome words from sales jargon: Hot, Follow up, Nurture, Not a fit, Won, Lost. | Plain words, each with a small hint underneath: **Interested** (call today), **Call again later** (in 2 days), **Not now** (check in a month), **No answer** (try tomorrow), **Wants a job or visa** (close it), **Not interested** (close it), **Paid** (now a client). The stored keys are unchanged. |
| "Lost" refused to save without a reason. | The reason is optional ("Why? (optional)"); with none it saves "Not interested". |
| Ten views plus source, stage and sort selects and a keys line always on screen. | Four views: **Reply now**, **Call today**, **All open**, **Closed**, and the search box. The other views, the selects and the keys line sit closed under **More filters**. |
| Five one-tap outcome buttons on every row. | One **Open** button per row and one plain status line ("Waiting for your reply", "Waiting: call them (too late to message)", "Today: First reply", "Late: was due ...", "Next: ... on ..."). The one-tap answers still exist for fast sorters: More filters > Show quick answers (remembered on that computer). Keys still work. |
| The sheet had a main button plus "Move to X", a row of six small buttons, tags for pipeline and score, and Tasks, Documents and History always open. | **One main button** ("Reply on WhatsApp", "Call them, then say what happened", "Say what happened", ...). "Now: stage · Next: step on date" as one sentence. Everything else (Edit, Move to stage, Details, Add note, Write a message, Score, email, country, score, fee, tasks, documents, history) is folded into **More: edit, stage, tasks, history**. |
| The outcome box showed the next-step fields every time. | **What happened?** shows "Next: Call again on 30 Dec. Change": the step is filled in from the answer and the fields open only on "Change". Save states read "Not saved yet: press Save" and "Saved: ..., time, by name". |
| The chat panel had window tags, an owner tag, "I'll take it", a Ctrl + Enter hint and a long notice. | One sentence: "You can reply here (about N hours left)" or "Too late to message here: call them". Call and Open in my WhatsApp links, the chat, the reply box and Send. Replying still takes the chat. |
| Every Sales tab for everyone (Leads, Pipeline, Follow-ups, WhatsApp, Messages, Reports, Contacts). | Staff see **Leads, Pipeline, Contacts**; owners and managers see every tab. A hidden tab still opens from a link (module `visible()` in `public/app.js`). |

## Send intro on my WhatsApp (28 Dec, owner)

The owner asked for a ready-written first message that opens in the adviser's own WhatsApp (Sara's or the owner's), and for the Desk
to record who picked the lead as soon as one of them presses the button.

- **The button**: "Send intro on my WhatsApp", the main button on a new lead's page, also next to "Call" in the chat panel and as
  "Send intro" on each new row of the Leads list. It is a normal `wa.me` link with the message typed in, so a phone opens the
  WhatsApp app and a computer opens WhatsApp Web or Desktop. The adviser still presses Send in WhatsApp.
- **The message** (Shortlist; owners change it in Sales > WhatsApp > Intro message, setting `sales.intro_text.shortlist`):
  "Hi {first name}, thank you for getting in touch regarding business setup in the UAE. Kindly answer the following so the right
  adviser can be assigned to you:" and then five numbered questions (activity, mainland or free zone, visas, when to start, email).
  After the thank-you it says where they found us, so they recognise the chat: "You reached us through our ad "<the ad's headline>"."
  (from the Meta ad they tapped), "You reached us through our website." or nothing when it is not known (`{where}` in the text).
  No ad link is sent: in the owner's test (28 Dec) the ad's fb.me link previewed as "Log in to Facebook", because Facebook hides the
  ad from WhatsApp's preview. https://shortlist.ae at the end is the only link, so WhatsApp previews the site (its picture and title).
  It ends "You can answer all of them in one message. To see how we work, visit https://shortlist.ae". {first name} is the WhatsApp name's first word, or "there". ATC gets no intro
  button until it has its own text.
- **What is logged on the press**: the person becomes the lead's owner and the owner of its Desk chat, so the alerts stop chasing it.
  A new enquiry moves to Contacted. The next step becomes "Read their answers, then call", due tomorrow, unless an outcome is already
  saved. The history gets "Picked by <name>: opened the intro message in their own WhatsApp". The "Reply to the new lead" tasks are
  closed. The list shows "picked by <name>, 5 min ago", and the lead leaves "Reply now".
- **Personal WhatsApp, not Business** (owner's test, 28 Dec: a phone with both apps opened WhatsApp Business): on Android the button is an
  intent link naming the personal app (`com.whatsapp`, falling back to wa.me if it is not installed); on iPhone `whatsapp://send`; on
  a computer wa.me. `waHref()` in `erp/public/views/leads.js`, also used by "Open in my WhatsApp".
- **The button never goes away after a press** (owner): the Desk knows WhatsApp was opened, not that the message was sent. It stays the
  main button ("Send the intro again") until an answer is saved under "What happened?", and stays in the chat box after that. The list
  says "Intro opened by <name>, 5 min ago: sent? Then say what happened"; each extra press is written to the history.
- **Someone else's lead**: the screen asks "<name> has this lead. Take it over?" first, and the history says who it was taken over from.
- **Limits**: the Desk sees the press, not whether Send was pressed in WhatsApp. The lead's answers arrive in the adviser's own
  WhatsApp, not in the Desk chat, so the adviser saves the result under "What happened?".
- Route: `POST /api/sales-lead/<id>/pick { force? }`. The sheet and list carry `intro` and `picked`. Test in `erp/test/leads-triage.test.mjs`.
- **A real form**: later, if wanted. Questions with tap buttons from the Desk number, or a Meta WhatsApp Flow form, would put the
  answers on the lead by themselves. Not built; the owner's choice.

## Junk (28 Dec, owner)

A **Junk** button on every open lead in the list: one tap, no questions, closes it at Lost with the reason "Junk: spam or nonsense"
(outcome `junk`). It leaves the open list at once, can be found under Closed, and any open answer reopens it. Any closing answer (Junk,
Not interested, Wants a job or visa, Paid) now also stops the "still waiting" WhatsApp alerts for that chat.

## Where it lives

Backend: `erp/src/modules/sales.js` has `OUTCOMES`, `saveOutcome`, `leadSheet`, `leadList` and `primaryFor`, behind the routes
`sales-leads` and `sales-lead/<id>[/outcome]`. `erp/src/leads.js` has `followupDue`, `followupPlan`, `queueFollowups` and
`takeFollowupAnswer`, behind the route `wa-followup` in `erp/src/modules/whatsapp.js`. Screen: `erp/public/views/leads.js`, with its
styles in `views/sales.css`. Tests: `erp/test/leads-triage.test.mjs`.

## Not done (ideas for later, each needs the owner's go)

- Bulk actions: tick many leads, then set one outcome for all of them.
- Saved replies inside the chat box (the Messages templates, inserted in one tap).
- A per-adviser daily target and a "my queue" view on Home.
- Reading Meta's per-message price from the invoice instead of the estimate table.
