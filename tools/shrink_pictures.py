"""Makes the manual's pictures smaller (256 colours), so the repository stays light.

Run by tools/manual_screenshots.cjs after it took the pictures. Needs Pillow
(pip install pillow); without it the pictures simply stay as they are.

Run:  python tools/shrink_pictures.py
"""

from __future__ import annotations

import sys
from pathlib import Path

PICTURES = Path(__file__).resolve().parent.parent / "docs" / "manual"
COLOURS = 256


def shrink(folder: Path) -> tuple[int, int]:
    """Rewrites every PNG in the folder with a palette of COLOURS colours.

    Returns the total size in bytes before and after.
    """
    from PIL import Image

    before = after = 0
    for file in sorted(folder.glob("*.png")):
        before += file.stat().st_size
        picture = Image.open(file)
        if picture.mode != "P":                      # already shrunk: leave it
            small = picture.convert("RGB").quantize(colors=COLOURS, method=Image.Quantize.MEDIANCUT,
                                                    dither=Image.Dither.FLOYDSTEINBERG)
            small.save(file, optimize=True)
        after += file.stat().st_size
    return before, after


def main() -> None:
    """Shrinks the pictures and prints the sizes."""
    try:
        before, after = shrink(PICTURES)
    except ImportError:
        print("Pillow is not installed: the pictures stay as they are.")
        sys.exit(0)
    print(f"pictures: {before / 1e6:.1f} MB -> {after / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
