import os, re, subprocess, sys, glob
T = os.path.dirname(os.path.abspath(__file__))
REPO = "/home/user/ai-reels-bot/channels/brickandmortarglobal/post_ideas"
LANGS = {"hi": ("Hindi", "Indians in the UAE and Indian investors"), "ur": ("Urdu", "Pakistanis in the UAE"), "ur-Latn": ("Roman Urdu", "Pakistanis in the UAE"),
         "ar": ("Arabic", "Arab expats and investors"), "ru": ("Russian", "Russian speakers from Russia and the CIS"), "zh": ("Chinese (Simplified)", "Chinese residents and investors"),
         "fa": ("Persian", "Persian speakers in the UAE"), "it": ("Italian", "Italians in the UAE and Italian investors"), "fr": ("French", "French speakers from France, Belgium, Switzerland, Lebanon and North Africa"),
         "de": ("German", "German speakers from Germany, Austria and Switzerland"), "tr": ("Turkish", "Turks in the UAE and Turkish investors"), "es": ("Spanish", "Spanish speakers from Spain and Latin America"),
         "pt": ("Portuguese", "Portuguese speakers from Brazil and Portugal"), "gu": ("Gujarati", "Gujaratis in the UAE and investors from India"), "pa": ("Punjabi (Gurmukhi)", "Punjabis from India"),
         "ml": ("Malayalam", "Malayalis from Kerala"), "ta": ("Tamil", "Tamils from India and Sri Lanka"), "te": ("Telugu", "Telugu speakers from Andhra Pradesh and Telangana"),
         "mr": ("Marathi", "Maharashtrians in the UAE and investors from India"), "bn": ("Bengali", "Bengali speakers from Bangladesh and India")}
os.makedirs(REPO, exist_ok=True)
files = sorted(os.path.basename(p) for p in glob.glob(f"{T}/src/c*.md"))
for code in (sys.argv[1:] or LANGS):
    name, aud = LANGS[code]
    r = subprocess.run([sys.executable, f"{T}/check.py", code], capture_output=True, text=True)
    last = r.stdout.strip().split("\n")[-1]
    m = re.search(r"(\d+) ideas checked, (\d+) errors", last)
    if not m or int(m.group(2)) or int(m.group(1)) != 1150:
        print("NOT READY", last); continue
    body = []
    for f in files:
        for l in open(f"{T}/out/{code}/{f}", encoding="utf-8").read().split("\n"):
            if not l.strip(): continue
            body.append(("\n" + l + "\n") if l.startswith("#") else l)
    head = (f"# Brick & Mortar Global: 1,150 post ideas in {name}\n\n"
            f"For: {aud}. Adapted from the English list `../post_ideas.md` (same numbers, same Still / Carousel marks), not translated word for word.\n"
            "The rules at the top of the English list apply here too: check every ⚠️ line on the day, never promise returns, keep it UAE-safe.\n"
            "Made by AI (28 Dec 2026): have a native speaker read a sample before this language's channel goes live. **Nothing here is posted automatically.**\n")
    open(f"{REPO}/{code}.md", "w", encoding="utf-8").write(head + "\n".join(body).replace("\n\n\n", "\n\n") + "\n")
    print("OK", code, last)
