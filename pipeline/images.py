"""Picture formats the reel steps can read (owner, 15 Dec: "Google gives WebP images").

JPG and PNG pass through untouched. Anything else Pillow can open - WebP above all (Google's image models and many sites
send it), also GIF, BMP, TIFF - becomes a PNG when it has see-through parts, else a JPG, so the renderer, ffmpeg, the
frame checks and the R2 paths all see a plain .png / .jpg.
"""
from __future__ import annotations

import io
from pathlib import Path

PLAIN = {"JPEG": ".jpg", "PNG": ".png"}


def common(data: bytes) -> tuple[bytes, str]:
    """(bytes, ".jpg" | ".png"). Raises if the bytes are not a picture Pillow can read."""
    from PIL import Image
    im = Image.open(io.BytesIO(data))
    if im.format in PLAIN:
        return data, PLAIN[im.format]
    im.seek(0)  # an animated WebP / GIF: its first frame
    im.load()
    see_through = im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info)
    buf = io.BytesIO()
    if see_through:
        im.convert("RGBA").save(buf, "PNG", optimize=True)
        return buf.getvalue(), ".png"
    im.convert("RGB").save(buf, "JPEG", quality=92, optimize=True)
    return buf.getvalue(), ".jpg"


def write(data: bytes, out: Path) -> Path:
    """Write a picture as .jpg / .png next to `out` (its own suffix is replaced). Unreadable bytes are written as they are."""
    try:
        data, ext = common(data)
    except Exception:  # noqa: BLE001 - not a picture Pillow knows: leave it to the caller's own checks
        ext = out.suffix or ".png"
    p = out.with_suffix(ext)
    p.write_bytes(data)
    return p


def fix_file(path: Path) -> Path:
    """A downloaded file in place: a WebP (or other) file becomes .png / .jpg; JPG and PNG stay as they are."""
    try:
        data = path.read_bytes()
        new, ext = common(data)
    except Exception:  # noqa: BLE001
        return path
    if new is data and path.suffix.lower() in (".jpg", ".jpeg", ".png"):
        return path
    p = path.with_suffix(ext)
    p.write_bytes(new)
    if p != path:
        path.unlink(missing_ok=True)
    return p
