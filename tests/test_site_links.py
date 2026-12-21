"""Caption links to the website (pipeline/site_links.py, caption.site_links in the profile)."""
import json
from pathlib import Path

from pipeline import site_links as SL

ROOT = Path(__file__).resolve().parent.parent
SHORTLIST = json.loads((ROOT / "channels/shortlist/profile.json").read_text())["caption"]["site_links"]


def test_no_setting_no_line():
    assert SL.line({}, "corporate tax", "facebook") == ""


def test_keyword_match_and_platform_links():
    t = "New companies must register for corporate tax within three months or pay AED 10,000"
    assert SL.pick(SHORTLIST, t) == "/guides/uae-corporate-tax-registration/"
    fb = SL.line(SHORTLIST, t, "facebook", 123)
    assert fb == ("📖 Poori guide (English): https://shortlist.ae/guides/uae-corporate-tax-registration/"
                  "?utm_source=facebook&utm_medium=social&utm_campaign=T-123")
    assert SL.line(SHORTLIST, t, "instagram", 123) == "📖 Poori guide (English): shortlist.ae/guides/uae-corporate-tax-registration/"


def test_topics_land_on_the_right_page():
    cases = {
        "Why Gulf families are moving wealth into a DIFC foundation": "/structuring/difc-adgm/",
        "Your DIFC will can name a guardian for your children": "/guides/difc-wills-steps-documents/",
        "The golden visa now lets founders sponsor parents": "/guides/golden-visa-family-sponsorship-children-parents/",
        "The golden visa route for founders and investors": "/guides/uae-golden-visa-founders-investors/",
        "New rules added for traders": "/guides/",  # "added" alone no longer means the Abu Dhabi virtual licence guide
        "Banks keep closing expat business accounts: the source of funds problem": "/guides/uae-business-bank-account-documents/",
        "Dubai's cheapest free zone is not the cheapest: setup cost explained": "/guides/uae-free-zone-company-cost/",
        "A story about nothing in particular": "/guides/",
    }
    for text, path in cases.items():
        assert SL.pick(SHORTLIST, text) == path, text


def test_every_page_exists_on_the_site():
    site = ROOT / "sites/shortlist/src"
    known = {"/guides/"} | {f"/guides/{f.stem}/" for f in (site / "content/guides").glob("*.md")}
    known |= {"/" + json.loads(f.read_text())["path"] + "/" for f in (site / "content/pages").glob("*.json")}
    known |= {f"/{f.parent.name}/" for f in (site / "pages").glob("*/index.astro")}
    for page in SHORTLIST["pages"]:
        assert page["path"] in known, page["path"]


def test_guide_written_from_the_reel_wins(tmp_path, monkeypatch):
    (tmp_path / "g").mkdir()
    (tmp_path / "g" / "my-guide.md").write_text("---\ntitle: x\nreel: T-77\n---\nbody")
    monkeypatch.setattr(SL, "ROOT", tmp_path)
    cfg = {**SHORTLIST, "guides_dir": "g"}
    assert SL.pick(cfg, "corporate tax", 77) == "/guides/my-guide/"
    assert SL.pick(cfg, "corporate tax", 78) == "/guides/uae-corporate-tax-registration/"


def test_no_duplicate_when_text_already_links_it():
    t = "Read it: shortlist.ae/guides/uae-corporate-tax-registration/ corporate tax registration"
    assert SL.line(SHORTLIST, t, "instagram") == ""
