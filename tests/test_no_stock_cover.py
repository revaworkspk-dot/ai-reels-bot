"""Decision 287: a photo-cover channel never falls back to the saved AI texture (the pen on old paper), and a photo
search still works when Brave is out of quota."""
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def run(code: str, channel: str = "shortlist"):
    head = "import sys, json; sys.path.insert(0, '.')\n"
    r = subprocess.run([sys.executable, "-c", head + code], capture_output=True, text=True, cwd=ROOT,
                       env={**os.environ, "CHANNEL": channel, "CLAUDE_CODE_OAUTH_TOKEN": "x", "DISCORD_BOT_TOKEN": "t",
                            "DISCORD_CHANNEL_ID": "1", "BRAVE_API_KEY": "k"})
    assert r.returncode == 0, r.stderr[-1500:]
    return json.loads(r.stdout.strip().splitlines()[-1])


COVER = ("from pipeline import make_reel as m\n"
         "asked = []\n"
         "m.R.real_photo = lambda *a, **k: None\n"
         "m.R.sticker = lambda *a, **k: None\n"
         "m.R.texture = lambda kind, *a, **k: asked.append(kind) or {'src': 'cover_texture.png'}\n"
         "m.ElevenLabs = lambda *a, **k: None\n"
         "c = m.cover_assets({'narration': 'Dubai now.', 'cover': {'text': 'A', 'texture': 'contracts', 'place': 'Business Bay'}})\n"
         "print(json.dumps([asked, c.get('texture')]))\n")


def test_photo_channel_never_asks_for_a_stock_backdrop():
    assert run(COVER) == [[], None]
    assert run(COVER, "ai")[1] == "gen/cover_texture.png"  # the AI channel keeps its texture covers


def test_rerender_swaps_a_stock_cover_for_two_of_the_reels_own_pictures(tmp_path):
    code = f"""
from pathlib import Path
import numpy as np
from PIL import Image
from pipeline import make_reel as m, reedit as E
gen = Path({str(tmp_path)!r}) / 'gen'; gen.mkdir()
m.GEN = E.GEN = gen; E.PUB = gen.parent
rng = np.random.default_rng(1)
def pic(n):
    Image.fromarray(rng.integers(0, 255, (8, 9), 'uint8')).resize((540, 960)).convert('RGB').save(gen / n)
pic('one.png'); pic('two.png')
for lay in 'ab':
    (gen / f'cover-{{lay}}.json').write_text(json.dumps({{'text': 'A', 'texture': 'gen/cover_texture.png'}}))
edl = {{'shots': [{{'type': 'hook', 'src': 'gen/one.png'}}, {{'type': 'image', 'src': 'gen/one.png'}},
                 {{'type': 'compare'}}, {{'type': 'image', 'src': 'gen/two.png'}}]}}
n = E.drop_stock_cover(edl)
got = [json.loads((gen / f'cover-{{lay}}.json').read_text())['texture'] for lay in 'ab']
print(json.dumps([len(n), got, E.drop_stock_cover(edl)]))
"""
    assert run(code) == [1, ["gen/one.png", "gen/two.png"], []]


def test_commons_is_searched_directly_when_brave_is_out_of_quota():
    code = """
from pipeline import real_assets as R, photo_hunt as PH
class Resp:
    def __init__(s, code, data=None): s.status_code, s._d = code, data
    def json(s): return s._d
page = lambda i, lic, w=1600: {'index': i, 'title': f'File:{i}.jpg', 'imageinfo': [{'url': f'https://upload.wikimedia.org/{i}.jpg',
    'mime': 'image/jpeg', 'width': w, 'height': 1200, 'extmetadata': {'LicenseShortName': {'value': lic}}}]}
def get(url, **k):
    if 'brave' in url: return Resp(402)
    if 'commons' in url: return Resp(200, {'query': {'pages': {'9': page(2, 'CC BY-SA 4.0'), '8': page(1, 'CC0'), '7': page(3, 'Fair use'), '6': page(4, 'CC0', 300)}}})
    return Resp(429)
R.requests.get = get
R.openverse_images = lambda q: []
got = [i for i, _ in PH.photo_candidates('Business Bay Dubai', wide=False)]
print(json.dumps([got, len(R.SEARCH_DOWN), '402' in next(iter(R.SEARCH_DOWN))]))
"""
    assert run(code) == [["https://upload.wikimedia.org/1.jpg", "https://upload.wikimedia.org/2.jpg"], 1, True]
