"""pipeline/desk.py: cards are noted only for channels with a Desk, as plain data, and sending never fails a run."""
import json

from pipeline import desk


def test_ai_channel_notes_nothing(monkeypatch, tmp_path):
    monkeypatch.setenv("CHANNEL", "ai")
    monkeypatch.setattr(desk, "OUT", tmp_path / "ev.jsonl")
    desk.note("script", title="x")
    assert not (tmp_path / "ev.jsonl").exists()


def test_shortlist_notes_cards_with_their_files_folder(monkeypatch, tmp_path):
    monkeypatch.setenv("CHANNEL", "shortlist")
    monkeypatch.setenv("GITHUB_RUN_ID", "123")
    monkeypatch.setattr(desk, "OUT", tmp_path / "ev.jsonl")
    assert desk.target() == "https://desk.shortlist.ae/hooks/reels"
    desk.note("voice", title="Free zones", audio="voice_mix.mp3")
    ev = json.loads((tmp_path / "ev.jsonl").read_text().splitlines()[0])
    assert ev["stage"] == "voice" and ev["run_id"] == "123" and ev["audio"] == "voice_mix.mp3"
    assert ev["base"] == "https://media.reva-works.com/reels/shortlist/123"


def test_send_without_identity_token_does_not_fail(monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("CHANNEL", "shortlist")
    monkeypatch.delenv("ACTIONS_ID_TOKEN_REQUEST_URL", raising=False)
    monkeypatch.setattr(desk, "OUT", tmp_path / "ev.jsonl")
    desk.note("error", what="Make reel", message="boom")
    assert desk.send() == 0
    assert "not sent" in capsys.readouterr().out


def test_workflows_may_sign_for_the_desk():
    from pathlib import Path
    for wf in ("make-reel.yml", "publish.yml"):
        text = (Path(__file__).resolve().parent.parent / ".github" / "workflows" / wf).read_text()
        assert "id-token: write" in text and "pipeline/desk.py send" in text
