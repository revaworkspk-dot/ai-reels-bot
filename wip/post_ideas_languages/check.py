import re, sys, glob, os
T = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = {"hi": r"[\u0900-\u097F]", "mr": r"[\u0900-\u097F]", "ur": r"[\u0600-\u06FF]", "ar": r"[\u0600-\u06FF]", "fa": r"[\u0600-\u06FF]",
           "ru": r"[\u0400-\u04FF]", "zh": r"[\u4E00-\u9FFF]", "gu": r"[\u0A80-\u0AFF]", "pa": r"[\u0A00-\u0A7F]", "ml": r"[\u0D00-\u0D7F]",
           "ta": r"[\u0B80-\u0BFF]", "te": r"[\u0C00-\u0C7F]", "bn": r"[\u0980-\u09FF]"}
KEEP = ["DLD", "RERA", "Ejari", "Oqood", "Dubai REST", "ICP", "GDRFA", "DET", "CBUAE", "EIBOR", "IRR", "XIRR", "ROI", "NPV", "NOI", "REIT", "LTV", "SPA", "NOC", "DEWA", "AED"]
LINE = re.compile(r"^(\d+)\. \*\*(Still|Carousel)\*\* · (.+) → \*(.+)\*$")
def load(path):
    items, heads = {}, []
    for l in open(path, encoding="utf-8").read().split("\n"):
        if not l.strip(): continue
        m = re.match(r"^(\d+)\. ", l)
        if m: items[int(m.group(1))] = l
        else: heads.append(l)
    return items, heads
code = sys.argv[1]
files = [sys.argv[2]] if len(sys.argv) > 2 else [os.path.basename(p)[:-3] for p in sorted(glob.glob(f"{T}/src/c*.md"))]
err = warn = total = 0
for f in files:
    sp, op = f"{T}/src/{f}.md", f"{T}/out/{code}/{f}.md"
    if not os.path.exists(op):
        print(f"ERROR {f}: missing output file" + (" - this source file was added after you started: re-read the last section of BRIEF.md ('Files c11 and c12'), then translate it" if f in ("c11", "c12") else "")); err += 1; continue
    s, sh = load(sp); o, oh = load(op)
    if len(sh) != len(oh) or any(a.split(" ")[0] != b.split(" ")[0] for a, b in zip(sh, oh)):
        print(f"ERROR {f}: heading lines differ (source {len(sh)}, yours {len(oh)}); keep ##/### and order"); err += 1
    for h in oh:
        if not h.startswith("#"):
            print(f"ERROR {f}: stray line that is neither a heading nor a numbered idea: {h[:60]}"); err += 1
    for n in sorted(set(s) | set(o)):
        if n not in o: print(f"ERROR {f} #{n}: missing"); err += 1; continue
        if n not in s: print(f"ERROR {f} #{n}: not in source"); err += 1; continue
        total += 1
        ms, mo = LINE.match(s[n]), LINE.match(o[n])
        if not mo: print(f"ERROR {f} #{n}: format broken (need 'N. **Still|Carousel** · text → *cta*')"); err += 1; continue
        if ms and ms.group(2) != mo.group(2): print(f"ERROR {f} #{n}: Still/Carousel changed"); err += 1
        if ("⚠️" in s[n]) != ("⚠️" in o[n]): print(f"ERROR {f} #{n}: ⚠️ note {'missing' if '⚠️' in s[n] else 'added'}"); err += 1
        if code in SCRIPTS and not re.search(SCRIPTS[code], o[n]): print(f"ERROR {f} #{n}: no text in the target script"); err += 1
        if code not in ("ur-Latn",) and o[n].strip() == s[n].strip(): print(f"ERROR {f} #{n}: left in English"); err += 1
        for num in set(re.findall(r"\d+", s[n].split(". ", 1)[1])):
            if num not in re.findall(r"\d+", o[n].split(". ", 1)[1]): print(f"WARN  {f} #{n}: number {num} not found"); warn += 1
        for k in KEEP:
            if re.search(rf"\b{re.escape(k)}\b", s[n]) and k not in o[n]: print(f"WARN  {f} #{n}: term {k} not found"); warn += 1
print(f"{code}: {total} ideas checked, {err} errors, {warn} warnings")
