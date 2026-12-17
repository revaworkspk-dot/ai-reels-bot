"""Decision 241: Roman Urdu narration -> Urdu-script voice text word for word; timings come back as the Roman words."""
from __future__ import annotations

from pipeline import urdu_voice as UV
from pipeline.elevenlabs_client import TimedWord

SPELL = {"Islamabad": "اسلام آباد", "ka": "کا", "naya": "نیا", "Greater": "Greater", "plan": "plan", "3,600": "چھتیس سو",
         "hai": "ہے"}


def fake_ask(words, context):
    fake_ask.asked = list(words)
    return [SPELL.get(w, "") for w in words]


def tw(texts):
    return [TimedWord(t, i * 0.5, i * 0.5 + 0.4) for i, t in enumerate(texts)]


def test_convert_word_for_word_with_fixes_and_tags():
    text, toks, groups = UV.convert("[warm] Islamabad ka naya Greater plan.", {"ka": "کا"}, ask=fake_ask)
    assert text == "[warm] اسلام آباد کا نیا Greater plan."
    assert toks == ["[warm]", "Islamabad", "ka", "naya", "Greater", "plan."]
    assert groups == [1, 2, 1, 1, 1, 1]
    assert "ka" not in fake_ask.asked and "[warm]" not in fake_ask.asked  # fixes and tags never go to Claude


def test_unknown_word_stays_latin():
    text, _, groups = UV.convert("Mumtaz hai", ask=fake_ask)
    assert text == "Mumtaz ہے" and groups == [1, 1]


def test_regroup_merges_multiword_spellings_into_roman_words():
    text, toks, groups = UV.convert("Islamabad 3,600 hai", ask=fake_ask)
    words = tw(text.split())  # اسلام آباد چھتیس سو ہے -> 5 voice words
    out = UV.regroup(words, toks, groups)
    assert [w.text for w in out] == ["Islamabad", "3,600", "hai"]
    assert out[0].start == words[0].start and out[0].end == words[1].end
    assert out[1].start == words[2].start and out[1].end == words[3].end


def test_regroup_when_voice_drops_the_tags():
    text, toks, groups = UV.convert("[warm] Islamabad hai", ask=fake_ask)
    words = tw([w for w in text.split() if not w.startswith("[")])
    assert [w.text for w in UV.regroup(words, toks, groups)] == ["Islamabad", "hai"]


def test_regroup_falls_back_to_length_shares():
    _, toks, groups = UV.convert("Islamabad ka naya plan", ask=fake_ask)
    words = tw(["a", "b", "c"])  # the voice split differently
    out = UV.regroup(words, toks, groups)
    assert [w.text for w in out] == toks
    assert out[0].start == words[0].start and abs(out[-1].end - words[-1].end) < 1e-6
    assert all(a.end <= b.start + 1e-6 for a, b in zip(out, out[1:]))


def test_speak_sends_language_and_returns_roman_timings():
    class FakeEL:
        def tts_with_timestamps(self, text, voice_id, language="", **style):
            self.sent = (text, language)
            return b"mp3", tw(text.split())
    el = FakeEL()
    orig = UV.ask_claude
    UV.ask_claude = fake_ask
    try:
        audio, words, sent = UV.speak(el, "Islamabad ka naya plan", "v", {}, display=["Islamabad", "ka", "naya", "PLAN"])
    finally:
        UV.ask_claude = orig
    assert el.sent[1] == "ur" and sent == el.sent[0]
    assert [w.text for w in words] == ["Islamabad", "ka", "naya", "PLAN"]


def test_same_roman_word_spelled_per_place():
    def ask(words, context):
        return ["ہے", "کہ", "capital", "راولپنڈی", "کے", "کچھ"]
    text, _, _ = UV.convert("hai ke capital Rawalpindi ke kuch", ask=ask)
    assert text == "ہے کہ capital راولپنڈی کے کچھ"
