# Desk status and next steps (handover, 8 Dec 2026; updated 15 Dec)

Read `erp/MODULES.md` (module contract) first. Read `src/core.js` only for the parts you need: it is large.

## Live
- **LIVE since 8 Dec 2026**: desk.shortlist.ae is behind Cloudflare Access sign-in (team `shortlist-erp`, free plan, one-time
  email code; named people from the secret `ERP_OWNER_EMAILS`) and uses the real ("live") database. Test mode is OFF: never
  deploy with mode `test` and never set TEST_KEY again (it would switch the Desk to the separate test database).
- AI is on (secret `ANTHROPIC_API_KEY`, pushed by the deploy). `VAULT_KEY` is made by the deploy.
- **Backups ON since 8 Dec 2026**: R2 bucket `desk-backups` (Shortlist account) connected; first backup 20261208T091742Z (0.56 MB,
  complete). Key in use: BACKUP_KEY_DESK (the Desk's own); the owners may still add GitHub secret ERP_BACKUP_KEY, then re-deploy.
- **Backups** (8 Dec, `src/backup.js`): every hour at :17 the Worker checks; when the newest good backup is over 22 hours old it
  copies every table (stored files included) in one consistent snapshot, gzips and encrypts it (AES-256-GCM, key from HKDF of the
  backup key and the backup id, each part bound to its place) and writes `desk/live/<YYYYMMDDTHHMMSSZ>/part-NNNN.bin` + a plain
  `manifest.json` (counts and checksums only) to R2 bucket `desk-backups` (binding BACKUPS, added by the deploy when the bucket
  exists). Kept: newest 7, all from 35 days, newest per month for a year, safety copies 90 days. Weekly restore drill: a separate
  Durable Object ("drill") restores the latest backup, every table's rows are counted, then it is emptied. Owners: Admin > Backups
  (back up now, check a restore now, restore a day: takes a "before-restore" backup first, then replaces all rows in one
  transaction; `backup_log` is never backed up or wiped). Keys: `BACKUP_KEY` (owners', from GitHub secret ERP_BACKUP_KEY, used
  first), `BACKUP_KEY_DESK` (made once by the deploy, never replaced), `BACKUP_KEY_OLD` (comma separated). Offline:
  `scripts/backup-open.mjs`. Status from here: workflow `erp-backup-status.yml` (names and sizes only). Tested locally in workerd
  (wrangler dev, local R2): backup, drill, restore, file byte-identical. Limit: the snapshot is held in memory (fine below ~40 MB of
  data; bigger needs a streamed version). The Vault's sealed values need the Worker's VAULT_KEY after a restore into a new Worker.
- Model: Claude Sonnet 5.5 (`claude-sonnet-5-5`, owners' choice 8 Dec 2026, was Opus 5.5), set in `src/ai.js`; the Worker variable `AI_MODEL` overrides it.

## Done
- Kernel: department plug-ins, files stored in the Desk database, AI document reading (intake), autonomy rules with
  approvals and undo, house agents on a daily cron, assistant, new shell and look. Tests: `cd erp && npm test` (115 pass).
- Ask the Desk with attachments (8 Dec): attach (or drop, or paste) up to 10 photos, PDFs or screenshots with a message, e.g.
  "file these receipts", "make a client from this licence and raise their setup invoice". Claude reads them and works through three
  tools: `file_document` (the same filing as the Inbox: receipts, bills, payment proofs matched to invoices, licences, passports...),
  `desk_act` (a proposal filed by the Desk AI on the person's behalf, run through the owners' automation rules; new kind `record.create`
  adds a record to any register except the vault) and `desk_api` (look-ups and edits; new records must go through desk_act).
  The person's own fences (entity, area, role) are checked first. From the chat, internal record-keeping (`chat: true` kinds and the
  kernel's task / contact / company / deal / record steps) runs at once unless the owners set that step to "Ask first"; outward steps
  (`outward: true`, message./post./reel., *.send, *.reminder) always wait for approval, then go to the outbox. Owners can make the chat
  ask first for everything (Automation > Autonomy, setting `auto.chat`). Each change is a step (`chat_steps` table) shown in the chat
  with links and Undo (`POST /api/chat-steps/<id>/undo`: removes created records, puts changed fields back, withdraws proposals, leaves
  anything edited since). Attachments are kept as documents (source "chat") and linked to what they filed. Code: `core.js` (chat section),
  `jobs.js` `runAssistant`, `app.js`, tests `test/chat.test.mjs`.
- Email the Desk (8 Dec): the Worker's `email()` handler takes mail from Cloudflare Email Routing (`src/mail.js`, `runEmail` in
  `jobs.js`). It acts only for an active Desk user (owners from OWNER_EMAILS too) whose mail the receiving server marked
  `dmarc=pass` for the From domain; anyone else gets no answer (logged as unknown-sender / unverified). Attachments (PDF, JPG, PNG,
  WebP, up to 10) go to the assistant like chat attachments; the reply (sent only to the sender, threaded) lists each step with links.
  Repeats are ignored (message id). Owners can make email requests ask first (Automation > Autonomy, setting `auto.email`).
  Automation > Requests lists every chat and email step with Undo, and the email log. Owner setup: `docs/go-live-keys.md`
  ("Email the Desk"); suggested address `desk@in.shortlist.ae` so the company mailboxes on shortlist.ae are not touched.
  Not yet tried with real mail: the DMARC check depends on Email Routing adding an Authentication-Results header; if the first test
  shows "unverified: the receiving server added no sender check", adjust `senderVerified` in `mail.js`.
  Long requests: the reply is sent when the work ends, inside the email event; if Cloudflare cuts that short, the work is still saved
  and listed under Requests, but no reply arrives.
- AI cost (8 Dec, after a licence upload cost about US$0.10 per request on Opus): chat turns now cache the instructions, tools,
  attachments and earlier turns (each later turn re-reads them at 5% of the price), run at effort "low" by default, and keep the
  same tool list between messages. Owners choose the model and effort in Automation > Autonomy (settings `ai.model`:
  claude-opus-5-5 default / claude-sonnet-5-5 / claude-haiku-5-5, `ai.effort`); the choice also applies to document reading jobs.
  Every request's cost at list prices goes to `ai_usage` (`src/models.js` has the price table); Automation > Queue shows today /
  this month by use and model, and each chat answer shows its own cost.
- Loosened (8 Dec, owners want the least human intervention): the chat may list, add and change vault entries through the vault's
  own addresses (never reveal, rekey or the access report; a stored password never reaches the AI; Undo does not remove vault entries).
  Outward steps from the chat run by themselves when an owner has explicitly set that step to "Let it run" (default still ask first).
  Every chat step is tried before it is filed; a step that cannot work goes back to the AI with the reason. Answers are plain text.
- Vault sign-in structure (8 Dec): each login has a type (bank, government, email, business app, social, device, other) and sign-in
  steps (`vault_factors`): codes by email / SMS (address or number, whose inbox or phone), authenticator, approve-on-app (UAE Pass,
  bank app), passkey, security questions (answer sealed), memorable words, PINs, backup codes, customer numbers (sealed), recovery
  contacts. Sealed parts are shown to people only (logged). Each item says what is usual for its type but not recorded ("missing");
  the chat saves what was said and asks one follow-up about the rest. New items have no change timer (NIST SP 800-63B); weak = under
  12 characters. The Vault keeper flags steps that depend on someone who left. Kernel: modules may add columns (`columns` in MODULES.md).
- One person, many companies (8 Dec): `individuals` holds each person once per entity (passport, visa, Emirates ID, PEP, contact);
  `client_people` is now a role link (person or a company holder, several `roles`, share, signing authority, start / end). A person is
  matched by passport, Emirates ID or visa number, then exact name; their details are copied onto every link. Passport / visa / EID
  dates are tracked once on the person (ref_type `individual`). Company shareholders are followed layer by layer for beneficial owners
  (25%+). A trade licence now records the people it lists, each once with all roles and shares. Screens: Clients > People (register and person page), client sheet shows roles, signing, other companies, ultimate owners.
  Older entries are linked to their person automatically on start (`backfill`, a new module hook).
- ID documents (8 Dec): passports, visas and Emirates IDs are read in full (sex, place of birth, issue dates, issuing country and
  place, UID, occupation, sponsor, father's name, MRZ...) and filed on the person (ref_type `individual`), so they count for every
  company the person is on; the whole reading stays on the stored file and shows on the person page. "Read again" works on filed
  documents too (Inbox and the person page). Older ID files on a company move to their person on start.
- Copy buttons across the Desk (ui.js): any fact or table value whose label is a name, number, TRN, passport, Emirates ID, visa, UID,
  licence, email, phone, IBAN, account or reference gets a Copy button (`COPY_LABEL`; dates and statuses excluded). Columns can force
  it with `copy: true` or turn it off with `copy: false`; `copyable(text)` and `copyButton(text)` are exported for screens.
- Vault per client (8 Dec): each login can belong to a client picked from the register (its name follows the client; a typed name
  links when it matches exactly). Passwords are grouped by client with a client filter ("Our own" = no client); each client page lists
  its logins with "Add a login". Older logins that only carried a client's name are linked on start.
  The Passwords tab is a tree: company > provider (authority, bank or service; filled from the site address by `providerOf`, editable)
  > logins, one branch open at a time; a search or "Due for a change" shows a flat list. The client page shows the same tree from the
  provider level (`vaultTree` exported from views/vault.js). A login at a well-known authority, free zone or bank with no address gets
  its official site (`KNOWN` in vault.js; homepages, check the exact login page). Modules can declare `links` ({ table, go, name }) so
  Ask the Desk's step cards name and link records kept behind module routes (vault logins and steps).
- Questions for you (8 Dec): when a reading is ambiguous the Desk asks instead of only flagging (`questions` table, `askQuestion`).
  An intake `apply` may return `question: { title, options: [{ label, hint }] }`; answering re-runs the filing with that hint
  (passport / visa / Emirates ID: which person or someone new; licence: which client or a new one; tenancy: which client; payment
  proof: which open invoice). Modules can add other kinds with `questions: { kind: (kit, q, hint) => ({ summary, links }) }`.
  Shown on Home > Questions (tile "Questions for you") and at the top of Ask the Desk when it opens; one tap answers.
  Also asked: company papers (which client; owners short of 100%: everyone, or a task to find the rest), any unclear reading of a
  licence, ID document, tenancy or company papers ("file it as read"). Agents can ask too: an agent item with kind "question" and
  options { label, do: { kind, title, payload } | task: {...} | later: days | close_dated }; not re-asked while open, answered
  within quiet_days, or put off ("ask me again", column `ask_again`). Renewals asks whether a licence 30 days out is being renewed;
  Collections asks what to do about an invoice a month late (final reminder, call, paid, later) instead of a third reminder.
- WhatsApp to the Desk (8 Dec; **LIVE on the UAE number since 9 Dec 2026**: production number in its own WhatsApp account, display
  name "Shortlist Consultancy FZE", payment card added, system user "Desk" given the account; the deploy step "WhatsApp number check"
  prints the number's state. Still to do: the 4 templates, business verification so the name shows, profile photo; steps in
  docs/go-live-keys.md "WhatsApp"). Plan, in order:
  1. Staff message the Desk's own WhatsApp number (text, photos, PDFs; voice notes read by Workers AI Whisper when the key allows it).
     The Desk finds the person by `users.phone` (Admin > Team > WhatsApp; full international number, one person each), works as them
     through `runAssistant` (via "whatsapp", own ask-first switch `auto.whatsapp`), replies with what it did, links and the Undo page.
     Strangers: logged by number only, no answer, nothing kept. Read-only people: told nothing was done. Built.
  2. `offer_choices` -> WhatsApp reply buttons (up to 3 short answers) or a list (up to 10); several at once -> numbered, answered "1 3". Built.
  3. Reminders: each has `channel` email | whatsapp | both (WhatsApp to Desk people with a number only). Inside the 24-hour window plain
     text, outside it the approved template `desk_reminder`. Built.
  4. Questions for you: new open questions go to owners, and managers working in the question's area (setting `whatsapp.questions`:
     managers | owners | off), 08:00-20:00 UAE, once each. Outside the window the template `desk_question` with an "Answer now" button;
     the tap opens the window and the question comes with its answers as buttons; one tap answers it as that person (same route as the
     screen). Typing "questions" re-sends them. Built.
  5. Leads (owners' go, 8 Dec, decision 131; `src/leads.js`, screen Sales > WhatsApp). One number for staff and leads: a number that is
     not a Desk person is a lead (setting `whatsapp.leads` on | off). An AI sales agent answers at once (no approval per reply), says it is
     an AI, qualifies (Shortlist: activity, free zone / mainland, visas, nationality, residence, timeline, name, email; ATC: goods, volumes,
     countries) and writes only to that lead's own contact and deal (opened through /api/lead-intake, pipeline shortlist-sales or atc;
     source "whatsapp <ref>" from "(ref:xyz)" in the first message, or "whatsapp ad: <headline>" from a click-to-WhatsApp ad). Its only
     tools: save_lead, hand_to_human; a lead's words never reach the staff assistant. Every answer has a "Talk to a person" button
     (also words like "agent", "human", "call me"): the AI stops (mode human), the lead is told the team will reply (office hours,
     setting `whatsapp.hours_note`), and everyone on the support list (`whatsapp.support` = Desk people with a number) gets an alert with
     "I'll take it" (template `desk_handoff` outside 24 hours); re-sent every `whatsapp.handoff_minutes` (15) up to 3 times until someone
     takes it. Staff reply in Sales > WhatsApp or by WhatsApp as "#12 text"; "Give back to the AI" ends the takeover. Firm prices / quotes,
     advice for their own case, upset people and an ATC wording-rule hit go to a person; "stop" ends all messages (reply blocked).
     What the AI knows: setting `whatsapp.lead_brief.<entity>` (Sales > WhatsApp > What the AI says), defaults in leads.js.
     Since 9 Dec (decision 133): the brief holds shortlist.ae's services and options; the agent answers fully, offers tappable answers
     (offer_choices; taps map back through wa_leads.choices), shows "Talk to a person" on its first answer only, and calls mark_qualified
     once the key facts, a name and an email or call time are known (deal to Qualified, support list alerted "qualified"). Effort: setting
     whatsapp.lead_effort (medium).
     Not built yet: the WhatsApp button on shortlist.ae / atc.shortlist.ae (needs the number), proactive messages to leads (templates).
  6. Clients on WhatsApp (9 Dec, decision 132; `src/clientwa.js`). On a person (Clients > People > WhatsApp access; owners / managers, consent
     tick; route POST /api/client-whatsapp/<id>; chat step client.whatsapp waits for approval) a number and a level: documents | status | full.
     That number's chat is kind "client" (wa_leads.kind): a client assistant whose only tools are my_companies, company_details (licence,
     shareholders and officers with passport / Emirates ID / visa details, beneficial owners, dates), list_documents / send_document (every
     file on their companies and those companies' people), and at "status" the work in progress and open invoices, at "full" make_request
     (a task). No PIN (owners). Never: passwords, logins, the vault, other clients. A role with an end date in the past gives no access.
     Access only reaches companies the person is on: client.whatsapp takes client_id (+ roles) and puts them on that company in the
     same step; access for a person on no company is refused (9 Dec, the first real plan left the link out).
     Files they send are kept on the person with a task to file them. Every copy sent is logged (event send-whatsapp on the file).
  7. Files on WhatsApp (9 Dec): reminder files go as documents; outside the 24 hours with the template `desk_document` (document header).
     "Send now" is due at once.
  8. Sum up first on WhatsApp (9 Dec, owners): staff requests that change anything get a numbered summary and "Yes, go ahead / Change
     something / Cancel" first; enforced in runAssistant (confirm option: changing tools refuse with CONFIRM_FIRST until confirmed); files sent
     with the request come along with the Yes; look-ups and files / reminders sent now to the person asking need no Yes. Setting
     whatsapp.confirm on | off (Automation > Autonomy). A "Go ahead?" with no step held (a plan in prose only) goes back to the AI once; the held steps are
     kept with the question, sent again with the Yes, and a different request while a plan waits drops it (the AI says so) (9 Dec screenshot).
  Code: `src/whatsapp.js` (protocol, batching, questions, reminders), `src/modules/whatsapp.js` (tables wa_in, wa_out, wa_threads,
  wa_question_sends; route /api/whatsapp-status), webhook `/hooks/whatsapp` in worker.js (Meta's X-Hub-Signature-256 checked with the app
  secret; stored at once, worked on by a Durable Object alarm 8 seconds after the person's last message so a burst of photos is one
  request). Screens: Admin > Team (number), Automation > Requests (in / out log), Autonomy (ask-first switch), Reminders (Send by).
  Tests: `test/whatsapp.test.mjs`. The deploy (`erp-deploy.yml`) puts the four Worker secrets from GitHub secrets ERP_WHATSAPP_TOKEN,
  ERP_WHATSAPP_PHONE_ID, ERP_WHATSAPP_APP_SECRET, ERP_WHATSAPP_VERIFY_TOKEN and adds an Access "bypass" app for
  desk.shortlist.ae/hooks/whatsapp only (removed again when the secrets are gone). Graph API version: Worker variable
  WHATSAPP_API_VERSION (default v23.0). Built without access to Meta's docs from the sandbox: check message shapes and limits against the
  first real messages (Automation > Requests shows each one and any error from Meta).
- Vault department: complete (sealed passwords, reveal log, document library).
- Accounts department: complete (invoices and quotes with a printable sheet, payments, expenses and bills read from photos,
  recurring invoices, services, VAT / profit / aging reports, Zoho Books CSV; agents Collections, Month close, Recurring).
  Credit notes (18 Dec, decision 247): Accounts > Credit notes and "Credit note" on an invoice that went out. Numbered CN-SL-YYYY-0001,
  full (the invoice's lines) or part; a draft changes, issuing applies it to the invoice's open balance (invoice column `credited`;
  fully credited and unpaid = status "credited"); anything beyond is owed back until "Refund paid" (owners / managers). Void of an
  unrefunded note (owners / managers, reason) gives the balance back; an invoice with live credit notes cannot be voided. Reports take
  issued notes off revenue, VAT on sales, standard / zero-rated sales and government fees in the period issued, and refunds off money
  received; Zoho Books CSV "Credit notes CSV" (Sales > Credit Notes > Import). Printable tax credit note sheet.
- Sales department: complete (pipeline boards and record sheet, follow-ups with gone-quiet / overdue / no-next-step lists,
  website enquiry intake and a private form address, message writer with WhatsApp / email links and starter templates
  (nothing is sent by the Desk), reports: funnel, win rate, sources, owners, lost reasons; AI lead scoring and follow-up
  drafts that wait for approval; agents Lead chaser, Follow-up writer, Weekly digest). Phone-width fix in `public/views/sales.css`.
- Sales > Leads "Send intro on my WhatsApp" (28 Dec 2026, decision 308): opens the adviser's own WhatsApp with the intro typed in; the press logs who picked the lead (owner, Contacted, next step, history); route `sales-lead/<id>/pick`, setting `sales.intro_text.shortlist`.
- Sales > Leads plain-language pass (28 Dec 2026, decision 307): plain outcome words with hints, four views + "More filters", one main button, extras under "More", staff see Leads / Pipeline / Contacts only.
- Sales > Leads (28 Dec 2026, decision 307): triage list (views, filters, sort, search, one-tap outcomes, keys j/k/Enter/h/f/n/a/x),
  lead sheet with stage bar, one main action, Outcome + Save (saved / unsaved shown; leaving unsaved work asks first), the WhatsApp
  chat with a reply box; "Follow up unanswered chats" (template `whatsapp.template.lead_followup`, count + estimated cost first,
  confirm with the count; answers saved as timeline + score, hot ones alert). `public/views/leads.js`, routes `sales-leads`,
  `sales-lead/<id>[/outcome]`, `wa-followup`. Audit: `docs/channels/desk-sales-audit.md`.
- People (HR) department: complete (8 Dec). Staff records with passport / visa / Emirates ID / labour card dates (feed Expiries),
  leave with working and calendar days and an estimated balance, owners-only pay and end-of-service estimate, payroll register
  (draft > approved > paid, CSV), hiring board + openings, onboarding / offboarding checklists, People agent, CV and staff-document intake.
  Screens: Overview, People, Leave, Documents, Hiring, Payroll (owners only).
- Marketing department: complete (week calendar, posts from idea to draft to approved to posted with the ATC / banned-word check,
  copy-and-post-by-hand or connected channels, results logging; campaigns with tracking links and cost per lead; reels bot runs
  (make / publish, credit warning, approval unless owner or manager); reports by source, campaign, reel and pillar; per-entity settings
  and channels; AI week planning, drafting and reworking for other channels; agents Content planner, Publisher, Performance watcher).
  Screens checked at 1280 and 390 px wide on 8 Dec. Phone-width fix in `public/views/marketing.css`.
- Reels studio (9 Dec, decision 134): Marketing > Studio shows the Shortlist reels bot's Discord cards (topics, script with its
  check, voice preview player, storyboard pictures per shot, video with covers, caption, publish results) with the same buttons.
  Bot side: `pipeline/desk.py` notes each card during the run (discord.py, storyboard.py, publish.py) and the last workflow step
  sends them to /hooks/reels (make-reel.yml, publish.yml), signed with GitHub's OIDC identity token (`id-token: write`; no secret).
  Only channels with `desk.url` in their profile take part (Shortlist). Storyboard stills and voice_mix.mp3 are now uploaded to R2.
  Desk side: `src/oidc.js` (token check: GitHub's key, audience = the Desk's host, repository = GITHUB_REPO), kernel `hooks`
  (core.js handleHook, worker.js /hooks/reels, opened in Access by erp-deploy.yml), `src/modules/marketing-studio.js` (cards ->
  one thread per reel; each button = the Discord button's make-reel / publish / set-cover inputs, via the outbox), screen
  `public/views/marketing-studio.js`. Owners / managers act at once; others file a `reel.step` for approval.
  **Buttons only start the bot once GitHub secret DESK_DISPATCH_TOKEN exists** (fine-grained token, this repo, Actions read and
  write) and the Desk is re-deployed; until then the steps wait in the outbox. Discord keeps working as before.
  9 Dec: the Studio is the ONLY place reels are made and published (owner: "architectural glitch"). Removed: the Reels tab, the
  post buttons Make / Publish the reel, executables reel.make / reel.publish, route marketing-reels. A calendar post of kind "reel" only
  links to a Studio reel ("Put on the calendar" there) and is marked posted when the bot reports it published; the AI no longer plans
  or drafts reels. Owners can empty Marketing for testing: Settings > Start afresh (route marketing-reset, confirm "START AFRESH").
  15 Dec (decision 216): each storyboard shot has "Upload my photo" (tap or drop a JPG, PNG or WebP on the picture) and, once
  changed, "Undo". The upload is filed in Marketing > Library as the uploader's own photo (source "studio") and the bot puts it on
  that shot (`plan` action shot do=upload / undo -> make-reel board `shot:<i>:upload|undo`; `libraryPhoto` makes the library row in
  `perform`, so an approval waits without one). The video card has "Upload my photo for the covers" (action cover-photo, re-edit
  FIX `cover=upload:<id>`, video made again) and, on a video made that way (card data `cover_upload`), "Undo my cover photo".
  `ui.js` `imageType`: a file's type from its name when the browser leaves it blank (.webp on some computers).
  16 Dec (decision 230): the shot button is "Upload photo or video" (the cover shot keeps "Upload my photo"): a video (MP4, MOV,
  WebM up to 95 MB) goes through `/api/library-video` into desk-media like Library > Add, then `plan` shot do=upload with
  `video_key`; `libraryVideo` files it in the Library as the uploader's own video (source "studio") and the bot gets FEEDBACK
  `{"desk_video": <id>}`. The board card shows a video shot's moving preview (`clip`, board/shotNN.mp4) over its still.
  Decision 231: the deploy writes `public/build.txt`; `app.js` reloads an open tab after a new deploy (on a page change or tab return, never mid-dialog/upload).
  16 Dec (decision 232): "Record a website" on every shot but the cover: a link + optional focus words (`plan` shot do=record,
  `recordUrl` keeps it to public http(s) pages) start make-reel `shot:<i>:record`; the bot files the recording through
  `/hooks/library` op `recorded` (video, source "website", page_url, credit = the site) and the sync tags it.
- Clients department: complete (8 Dec). Register of companies and individuals, people with shares (100% cap, 25%+ = beneficial
  owner), KYC reviews (every check before approval, high risk needs owner/manager, next review 1/2/3 years by risk), dated items
  for licence / establishment card / tenancy / passport / visa / Emirates ID, Renewals list with "Renewed", delivery board,
  partners, checklists (setup, visa, licence renewal, ATC onboarding). AI reads trade licences, passports, visas, Emirates IDs,
  tenancies and MOAs and files them on the right client (unclear readings wait for a check). Upload link: a private page
  (`public/upload.html`, served at `/u/<token>`) where a client sends photos/PDFs that are read and filed. A won sale proposes
  opening the client file and starting its checklist. Agents: Renewals (60/30/7 days), KYC reviews, Document chaser.

- Fiori look (8 Dec, owners' decision 123): every screen uses UI5 Web Components with the Horizon theme and the 72 font (shell bar
  with search, entity switch, Ask the Desk and profile; side navigation; icon tab bar; launchpad tiles; Fiori dialogs, tables, lists,
  tags, toasts). Bundled by `npm run build` (`ui5/entry.js`, `ui5/build.mjs`) into `public/ui5/` (not committed; the deploy and test
  workflows build it). To use another UI5 component, import it in `ui5/entry.js`. Invoice / quote sheets keep the letterhead.
  Preview every screen locally: `npm run build && node scripts/preview.mjs` (serves public/ with the test world, sample records
  loaded, signed in as owner) then open http://localhost:8787. Checked at 1280 and 390 px wide on 8 Dec (51 screens, dialogs, menu,
  assistant, search, invoice print).

- Annual accounts and corporate tax: built 18 Dec (decision 246; `src/modules/annual.js`, `public/views/annual.js`, `test/annual.test.mjs`,
  `src/xlsx.js`, `public/share.html`). Area `clients`. A section on every company client's sheet and the tab Clients > Accounts and tax.
  Profile per client (`client_tax`: financial year end MM-DD, days for the accounts (default 180: check per free zone), audit needed,
  CT registered). One row per financial year (`annual_accounts`): files kept as received (Excel .xlsx, PDF, photos; kernel `files`
  ref_type `annual_accounts`), AI job `annual.read` reads the figures (this year and the year before), the trial balance and points to
  check; the Desk adds its own checks (trial balance balances, assets = liabilities + equity, revenue - expenses = profit). Deadlines as
  dated items (ref_type `annual_accounts`, kinds `annual-accounts` and `corporate-tax`; CT return due at the end of the 9th month after the
  year end). CT estimate (`CT` rules in the module: AED 375,000 at 0%, 9% above, Small Business Relief to AED 3m revenue for periods
  ending by 31 Dec 2026, USD at 3.6725) shown as an estimate only; the owners are to re-check the rules with the FTA. Agent "Annual
  accounts and tax" adds each new year, tasks 30 / 7 days before accounts or audit are due, and from 60 days before the CT return asks
  "Has X filed?" (Yes / Not yet: add a task / Not needed / ask again). Chat steps `annual.ct`, `annual.profile`. Share links for bankers
  and auditors (owners and managers): chosen years, 7 / 30 / 90 days, stop any time, every opening and download logged
  (`annual_shares`, `annual_share_opens`), page `/s/<token>` with the Shortlist mark (decision: Shortlist logo on the page, the files
  untouched). Trial balance to Client books: AI job `annual.to-books` maps lines to the book's chart; a draft opening entry dated the day
  after the year end (balance-sheet heads, the year's results into 3130 retained earnings, USD converted to AED, no VAT) waits in Client
  books to be checked and posted. Excel is now accepted everywhere files are (uploads, Inbox, email, WhatsApp; `.xls` refused with a
  hint) and reaches the AI as text. The deploy now lets people with a private link reach `/u/*`, `/s/*` and `/api/public/*` past
  Cloudflare Access (before this, client upload links could not be opened by people outside). Checked at 1280 and 390 px wide.

- Client books department: built 8 Dec (owners' decisions 124-126; `src/modules/books.js`, `public/views/books.js`, `test/books.test.mjs`).
  Own area `books` (tick "Books" for a person in Admin > Team; the firm's Accounts area does not open it). One book per client from the
  clients register (`book_clients`: Full IFRS / IFRS for SMEs, TRN, VAT registered, financial year start, books start, locked-until).
  Chart copied from one IFRS-based template (`TEMPLATE`: groups 1-6 and two-digit sub-groups, four-digit heads, UAE heads 1270 input VAT,
  2130 output VAT, 2140 corporate tax, 2210 end-of-service, 6140 government and visa fees). Entries (`book_journals`): drafts change
  freely; posting numbers them JV-00001 per book, checks debits = credits, the books start and the locked period, and writes the ledger
  (`book_lines`, never updated or deleted). Corrections only by reversal (owner / manager, with a reason). VAT code on every line
  (SR / ZR / EX / OS / RC); SR adds a VAT line to 1270 (costs, assets) or 2130 (income, others), RC adds both. Locking: owner / manager;
  opening a locked period again: owner with a reason (logged). Reports at `/api/books/<id>/tb|pl|bs|gl|csv` (trial balance, P&L,
  balance sheet with earlier and this year's unclosed profit, ledger with running balance, CSV of the journal / trial balance / chart).
  AI posting: intake type `client_document` (area books) finds the book (the client's upload zone, a note, the TRN or name, else a
  question), then AI job `books.classify` picks heads from that book's chart and files `books.post` through kit.act (auto: true, so
  sure ones post at once; doubts, a question, a total that does not add up, another currency or a locked date drop the confidence and
  it waits in Approvals). No head fits: it proposes `new_account` under a group and the entry always waits for an owner (confidence 0).
  Agent "Books keeper" makes a task for drafts left a week. Checked at 1280 and 390 px wide.
  Chat: step `books.open` opens books from a loosely typed client name with defaults (IFRS for SMEs, AED, January, VAT registered);
  register searches (`?q=`) also match with spaces and punctuation ignored (8 Dec, after "Riverstone" missed "River Stone FZ-LLC").

- Email reminders (8 Dec, decision 127; `src/modules/reminders.js`, `public/views/reminders.js`, `test/reminders.test.mjs`): table
  `reminders` (local time + zone Asia/Dubai | Asia/Karachi | UTC, kept as next_at in UTC; repeats none/daily/weekdays/weekly/monthly/
  yearly with until), `reminder_sends` log. The Worker checks every 15 minutes (cron 2,17,32,47) and after any queue run
  (`ErpStore.sendReminders`, claims rows as 'sending' so nothing goes twice) and sends via the `send_email` binding SEND_EMAIL from
  REMINDER_FROM = reminders@desk.shortlist.ae (wrangler.toml; Cloudflare Email Sending, desk.shortlist.ae onboarded 8 Dec; free plan = verified addresses only, Workers Paid = anyone). Without the binding reminders wait. Cloudflare sends only to verified destination addresses: owner
  steps in docs/go-live-keys.md "Email reminders". Staff see reminders they made or receive; owners see all; outside addresses need
  owner / manager (screen) or approval (chat). Ask the Desk has a new tool `offer_choices`: buttons under its message (one tap, or
  several then Send, or "Something else"); its turn ends there. send_now: true sends within a minute (the chat wakes the queue after each answer). `files` (up to 5 Desk documents, 20 MB) go as email attachments (multipart MIME, `newMime` in mail.js).
  Chat steps carry `_asked_by` (the person who asked; the step runs as the Desk AI): reminders made in the chat belong to that person,
  so they can list, pause and cancel their own by chat; the prompt maps "remind me", "my list" (tasks with owner_id), morning 09:00 etc. Checked locally in workerd: the send_email binding sends.

- Client subscriptions (8 Dec, decision 129; `src/modules/subscriptions.js`, `public/views/subscriptions.js` used by the Clients tab
  "Subscriptions" and a section on each client page, `test/subscriptions.test.mjs`; area clients). Tables `subscriptions` (login_email,
  login_type, vault_item_id, amount VAT included, vat_rate, cycle, renews_on, paid_by shortlist-card|shortlist-bank|client-card|client-bank|other,
  card_label = a name only, recharge) and `subscription_charges`. Action / chat step `subscription.charge`: Shortlist paid -> Accounts
  expense (billable unless our own company: name = company.legal_name or starts with "Shortlist" / "Africa Trade Connect") + client books
  entry (6350 or book_head, VAT SR, against 2175 Due to Shortlist; client paid -> against 1220). Renewal date moves on one cycle; renewal
  shows under Expiries (dated_items kind subscription); agent "Subscription renewals" asks "was it charged?". Route /api/owed-to-us[/client].
  Books template has 2175 (system due_firm); `backfill` adds it to books opened before.

- Import (LIVE since 15 Dec 2026, deploy run 49476133523, secure mode; owners' request: move the separate Supabase "vault" into the Desk; `src/modules/import.js`, `public/views/import.js`,
  `public/views/unzip.js`, tests `test/import.test.mjs`). Admin > Import, owners only (the assistant is barred in jobs.js; managers, staff,
  agents refused). The owner drops one CSV (Supabase Table Editor > Export to CSV), says what it holds (clients, people, vault logins,
  other records) and the entity; the Desk guesses a place for every column (changeable), then previews without saving: new / matches
  existing (clients by licence number or name; people by passport, Emirates ID, visa, then exact name; logins by client + name + username)
  / already there / problem. Matches only get their empty fields filled. Columns with no field go to the record's notes ("Imported details");
  a column whose header looks secret can only be sealed or left out. Logins go through the Vault's own routes, so passwords, security
  answers, PINs, memorable words, customer numbers and backup codes are sealed with the row binding; security questions, code-by-email
  addresses and SMS numbers become sign-in steps. People and logins find their company by name or by its Supabase id from an earlier
  file (`import_refs`); "Add companies that are missing" makes them. Other records go to `import_records` (Admin > Import > Imported
  records, Desk search) with any secret columns sealed into a Vault secure note. Saving: POST op commit is caught by the Worker
  (`importCommit`): owner check, dry check, a "before-import" backup (kept 90 days like before-restore), then the import in one transaction
  with the backup id; a failed backup imports nothing (test mode has no backups). Kept: counts only (`imports.counts`, history line
  "import"), ids made / filled (`import_items`). Undo per import: removes what it made, empties what it filled, keeps records changed or
  used since. Documents: Admin > Import > Documents and the Inbox now take many files or a zip (opened in the browser; PDFs and pictures
  go to the Inbox to be read and filed). Kernel: `kit.remove(resource, id)`; custom routes get `req.backup` (set only by the Worker).
  A share that would take a company past 100% is left out (person still linked, the figure kept in the link's notes) instead of failing the row.
  Logins kept as a JSON list in one cell (Supabase `login_sets`: label, username, password) become one Vault login each; a JSON list of
  security questions (`secret_questions`) becomes sealed security-question steps. Passwords that look scrambled by the old app
  (key "encrypted…", "hash", or ciphertext-like values) make the row a problem, so nothing useless is sealed.
  Limits: 4 MB and 5,000 rows per file.
- **Functional bug fixes (21 Dec 2026, owners' go; access/permission items skipped on the owners' word)**: deal currency on the invoice;
  subscription charges in another currency converted at a stored rate (`fx.aed_per` setting, USD built in) or refused; reminder / invoice
  emails never queued twice (older-stage reminder proposals close); sent invoices keep date, buyer, TRN, address, currency; recurring
  invoices keep an anchor day (31st stays month end) and a rejected draft moves the date on (subscriptions anchor too); subscription
  journals balance to the fils; books not VAT registered get no VAT lines; corporate tax: periods starting before 1 Jun 2023 not
  required, Small Business Relief checks earlier periods, return due exactly 9 months after period end; stuck outbox / AI jobs / lead
  messages swept after 15 minutes (`sweepStuck` in jobs.js; a send that may have gone out is marked failed, never resent by itself);
  reminders: Send now keeps the usual time, a cancel made mid-send is kept; HR: leaving becomes left after the last day, payroll
  pro-rated by days employed, one currency per run, net never below zero; "Renewed" on a staff document writes the employee record;
  a deal added at a closed stage goes through moveDeal; undo of an automatic payment runs the delete checks; after a restore queued
  outbox items and AI jobs are "held" (Automation > Queue: Release); backup ids get random characters, unknown kinds never pruned;
  `backup-open.mjs` takes BACKUP_KEY_DESK; a task + Admin warning when the newest good backup is over 30 hours old; 60 MB per upload
  link, 40 MB per WhatsApp lead chat; WhatsApp question filter in SQL; Studio article cards and stable event ids (pipeline/desk.py
  sends every card in batches of 40); approvals / questions totals; import flags unclear day/month, Dubai dates for timestamps, xlsx
  inflate cap; marketing: failed-post edits and new slides on an approved carousel go back to draft, a killed reel cannot publish, a
  later pause supersedes an older go-live order, the ad cap counts "pausing". Tests: `test/fixes.test.mjs`.

## Next (do not start without the owners' go, in this order)
1. Bank statement upload and matching (per client book).
2. VAT return per client: the FTA VAT201 boxes from the VAT codes on the lines.
3. Year-end close and the IFRS / IFRS for SMEs statements (layout and steps by the book's framework).
4. UAE e-invoicing through an accredited provider.
5. Later, owners to decide (8 Dec: "no need to upgrade now"): Cloudflare Workers Paid (US$5/month) for email to any address
   (clients) and higher limits (requests, CPU time, subrequests). Until then reminders go to verified addresses only.
6. A parallel-run comparison for the first quarter (Desk books against the current books); the client above AED 50m (full IFRS) moves last.
7. Marketing (decision 134): reels studio BUILT 9 Dec (below). Next: static / video ad creatives, then Meta ads and spend.
   10 Dec (decision 148): the Posts tab is folded into Studio (one place to make and publish). Text and picture posts are written
   with the AI, approved, then "Ready to post" and put up by hand, ticked off per channel; the never-built `social.post` connector
   and Carousel (no slides) are removed.
   10 Dec (decision 149): BUILT real Facebook/Instagram posting (channel "By the Desk" -> social-post.yml with the channel's
   publishing keys, results back through /hooks/posts) and carousels (AI or typed slides -> Make the slides -> Library photos,
   pipeline/post_slides.py). Not yet tried with a real post: the first one needs the owner's go.
   10 Dec (decision 150): published reels get "Share to WhatsApp Status" (phone share sheet, video via /api/reel-video) and a
   reminder task; no WhatsApp Status API exists.
   Later: connect the ATC reels bot to the ATC side of the Desk.
   Meta ads setup (owner, 9 Dec): ad account "Shortlist – Ads", ID 1176799618229599, in business portfolio shortlist.consultancy
   (business_id 2542745792797567; NOT the empty "Shortlist Consultancy" portfolio). AED, Dubai time, billed to Shortlist Consultancy FZE
   (UAQ Free Trade Zone), Visa set. Meta monthly spending limit AED 1,500 (backstop; the Desk enforces its own cap). Concept agreed in chat:
   phase A read-only spend/results, B lead forms + WhatsApp ad leads into the CRM (+ Conversions API back), C create campaigns paused ->
   owner taps Go live, monthly cap per company, D guard rules + weekly AI suggestions. Nothing built yet.
   Desk key ready (9 Dec): GitHub secret ERP_META_ADS_TOKEN = system user "Desk" token for app "Shortlist Desk" (992776946905599),
   never expires, 28 scopes incl. ads_read, leads_retrieval, pages_manage_ads, Instagram + WhatsApp; NO ads_management /
   ads_mcp_management (spending needs the owner's go, decision 135). 10 Dec: the owner approved spending rights (decision 145) and
   regenerated the key: 34 scopes incl. ads_management, ads_mcp_management, pages_manage_posts, read_insights, instagram_content_publish,
   leads_retrieval, catalog_management, threads_business_basic; never expires; ad account Shortlist – Ads (AED, Asia/Dubai) readable. Check any time with
   workflow meta-check.yml (read-only). The key stays in GitHub only: the Desk never holds it.
   Phase A BUILT 9 Dec: Marketing > Ads (read-only). Workflow meta-ads-sync.yml (every 3 h, pipeline/meta_ads.py) reads
   channels/<id>/profile.json "meta_ads.account" and posts to /hooks/ads (GitHub OIDC, like /hooks/reels; Access bypass made by
   erp-deploy.yml). Desk: src/modules/marketing-ads.js (tables mkt_ad_accounts / mkt_ad_items / mkt_ad_daily, report route
   marketing-ads, agent "ads-guard", Home tile), view public/views/marketing-ads.js, settings "Monthly ad budget" + "Target cost
   per result" (Marketing > Settings). Meta campaign name containing a Desk campaign's tracking code links them (or link by hand);
   the Desk campaign's "spent" then comes from Meta. Next: phase B (Meta form leads + WhatsApp ad chats into the CRM, Conversions API).
   Phases B + C BUILT 10 Dec (decisions 146-147; src/modules/marketing-adplans.js, view in marketing-ads.js, tests adplans.test.mjs):
   Marketing > Ads > "Campaigns made from the Desk": owners/managers draft (goal WhatsApp chats or Meta lead form, UAE 28-55 by default,
   daily budget, last day, picture URL, text) -> "Make in Meta (paused)" -> an order (mkt_ad_jobs) the workflow meta-ads-sync.yml collects
   from /hooks/ads (op pull/results) and makes campaign, ad set, ad all PAUSED -> only an OWNER's Go live, refused beyond what is left of the
   month's cap (Marketing > Settings "Monthly ad budget", seeded Shortlist 1,000 / ATC 500); Go live also sets the Meta campaign's spend_cap
   to that amount. Cap reached -> the Desk orders its campaigns paused + task. The Desk starts the workflow (mode act) through the outbox
   (github.dispatch); the 3-hourly sync also carries out any orders. Phase B: Meta lead-form answers -> deals (source "meta form", via
   lead-intake, campaign linked); WhatsApp ad chats get their ad's campaign; Conversions API events (Lead, Purchase) queued in mkt_ad_events
   and sent once channels/<id>/profile.json meta_ads.dataset (and waba for WhatsApp) are set. Not deployed until the owners say yes.

## Still to do
All departments are done (sales, clients, marketing, accounts, client books, People/HR, vault). The Desk is secured (Cloudflare Access) and live.

## How to work (owner's instruction: save usage)
- Decision 128: the AI is a worker with as few limits as possible. Every new feature gets a chat step (`chat: true` executable) or an
  API action the chat can call, defaults instead of questions, `offer_choices` only for truly missing facts.
- One department per session, built directly, no parallel builders. Keep replies short.
- Deploy (live, behind sign-in): `env -u GH_TOKEN gh api -X POST repos/revaworkspk-dot/ai-reels-bot/actions/workflows/erp-deploy.yml/dispatches -f ref=main -f 'inputs[mode]=secure'`
  Never `mode=test`: the Desk is live with real data.

## Known gaps
Fixed on 8 Dec: the private page now also shows the sales enquiry form (and the Website form dialog gives its address);
the phone-width fix is in app.css (module copies removed); resources can list `redact` columns that stay out of the
history (client people and staff ID numbers use it); vault secrets are bound to their row (v2 format, v1 still opens) and
the key can be rotated: put the new key in VAULT_KEY and the old one in VAULT_KEY_OLD (Worker secrets, comma-separated
for several), press "Re-seal with the current key" in Vault, Access, then remove VAULT_KEY_OLD.
Also fixed: chat links for KYC reviews and partners; a chat Undo leaves redacted columns alone and says so (their old value
is never written down).
- Left as designed: a licence read in the chat (or the Inbox) opens a new client directly, not through an approval; the chat's Undo
  removes it. Gating this behind "Ask first" would need a `client.create` proposal kind in the clients intake.
- Steps made by `desk_api` actions that call other systems (none today) could not be undone.
- Later: secure the Desk (Cloudflare Access + `ERP_OWNER_EMAILS`), Meta keys for posting, `DESK_DISPATCH_TOKEN` for reels.
