"""Monthly fact re-check of the guides (pipeline/recheck.py, decision 226)."""
import json

from pipeline import recheck as R

PAGE = '''---
title: "Fees"
updated: 2026-12-15
published: 2026-12-01
reel: "T-9"
---

The licence costs USD 350 a year. The confirmation statement costs USD 300.

## Sources

- [DIFC](https://www.difc.com/)
'''


def test_exact_change_moves_updated_only():
    text, applied, refused = R.apply_changes(PAGE, [{"old": "costs USD 350 a year", "new": "costs USD 400 a year",
                                                     "why": "New fee table", "source": "https://x"}], "2027-01-02")
    assert "costs USD 400 a year" in text and "updated: 2027-01-02" in text and "published: 2026-12-01" in text
    assert len(applied) == 1 and refused == []


def test_no_change_keeps_the_date():
    text, applied, _ = R.apply_changes(PAGE, [], "2027-01-02")
    assert text == PAGE and applied == []


def test_refuses_ambiguous_missing_and_locked_edits():
    changes = [{"old": "costs USD", "new": "x", "why": "", "source": ""},          # twice in the page
               {"old": "not in the page", "new": "x", "why": "", "source": ""},
               {"old": "published: 2026-12-01", "new": "published: 2025-06-01", "why": "", "source": ""},
               {"old": 'reel: "T-9"', "new": 'reel: "T-1"', "why": "", "source": ""}]
    text, applied, refused = R.apply_changes(PAGE, changes, "2027-01-02")
    assert text == PAGE and applied == [] and len(refused) == 4


def test_front_matter_check():
    assert R.front_matter_ok(PAGE)
    assert not R.front_matter_ok(PAGE.replace('title: "Fees"', 'title: "Fees'))


def test_summary(tmp_path):
    (tmp_path / "a.json").write_text(json.dumps({"slug": "a", "checked": 12, "applied": [{"why": "Fee rose to USD 400"}]}))
    (tmp_path / "b.json").write_text(json.dumps({"slug": "b", "checked": 8, "applied": []}))
    s = R.summary(tmp_path, "https://shortlist.ae")
    assert "2 guides, 20 facts checked, 1 updated" in s and "https://shortlist.ae/guides/a/" in s and "Fee rose" in s
    (tmp_path / "a.json").write_text(json.dumps({"slug": "a", "checked": 1, "applied": []}))
    assert "every guide keeps its date" in R.summary(tmp_path, "https://shortlist.ae")
