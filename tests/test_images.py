"""WebP everywhere (owner, 15 Dec: "Google gives WebP images")."""
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import images, real_assets  # noqa: E402


def _webp(mode="RGB"):
    from PIL import Image
    buf = io.BytesIO()
    Image.new(mode, (500, 900), (200, 30, 30, 128) if mode == "RGBA" else (200, 30, 30)).save(buf, "WEBP")
    return buf.getvalue()


def test_webp_becomes_jpg_or_png_with_see_through_kept(tmp_path):
    from PIL import Image
    p = images.write(_webp(), tmp_path / "beat3.jpg")
    assert p.suffix == ".jpg" and Image.open(p).format == "JPEG"
    p = images.write(_webp("RGBA"), tmp_path / "cut.png")
    assert p.suffix == ".png" and Image.open(p).mode == "RGBA"


def test_jpg_and_png_pass_through_untouched(tmp_path):
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (40, 40), "blue").save(buf, "PNG")
    p = images.write(buf.getvalue(), tmp_path / "x.jpg")  # a PNG that was named .jpg gets its right name, same bytes
    assert p.suffix == ".png" and p.read_bytes() == buf.getvalue()


def test_a_downloaded_webp_file_is_renamed_and_converted(tmp_path):
    f = tmp_path / "logo.webp"
    f.write_bytes(_webp())
    p = images.fix_file(f)
    assert p.suffix == ".jpg" and not f.exists()


def test_real_photo_save_turns_webp_into_jpg(tmp_path):
    p = real_assets.save_image(_webp(), tmp_path / "photo")
    assert p and p.suffix == ".jpg"
