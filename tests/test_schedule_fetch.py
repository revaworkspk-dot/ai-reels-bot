"""The timer's queue read (decision 294): a browser-like agent, 404 = no queue, any other failure is an error."""
import io
import urllib.error

import pytest

from pipeline import profile, schedule as S


def _fake(code=None, body=b"[]", seen=None):
    def urlopen(req, timeout=0):
        (seen if seen is not None else []).append(req)
        if code:
            raise urllib.error.HTTPError(req.full_url, code, "x", {}, io.BytesIO())
        return io.BytesIO(body)
    return urlopen


def test_fetch_queue(monkeypatch):
    monkeypatch.setattr(S.time, "sleep", lambda s: None)
    p, seen = profile.load("shortlist"), []
    monkeypatch.setattr(S.urllib.request, "urlopen", _fake(body=b'[{"run": "1", "at": 5}]', seen=seen))
    assert S.fetch_queue(p) == [{"run": "1", "at": 5}]
    assert "urllib" not in seen[0].get_header("User-agent").lower()
    monkeypatch.setattr(S.urllib.request, "urlopen", _fake(404))
    assert S.fetch_queue(p) == []
    monkeypatch.setattr(S.urllib.request, "urlopen", _fake(403))
    with pytest.raises(S.QueueError):
        S.fetch_queue(p)
    rows, errors = S.busy_channels()
    assert rows == [] and errors and all("403" in e for e in errors)
