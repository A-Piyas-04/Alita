"""Draws brand/texture/brushed.webp: brushed metal that tiles, for both apps and both themes.

Run by hand when the look changes: python scripts/make-texture.py (needs numpy and Pillow).
"""

from pathlib import Path

import numpy as np
from PIL import Image

SIZE = 384
STRENGTH = 10  # of 255: felt more than seen, so text on it stays easy to read
rng = np.random.default_rng(7)


def smear(a: np.ndarray, length: int, axis: int) -> np.ndarray:
    """A blur that wraps round, so the edges of the tile meet."""
    kernel = np.zeros(SIZE)
    kernel[:length] = np.hanning(length + 2)[1:-1]
    kernel /= kernel.sum()
    shape = [1, SIZE] if axis == 1 else [SIZE, 1]
    spectrum = np.fft.fft(a, axis=axis) * np.fft.fft(kernel).reshape(shape)
    return np.real(np.fft.ifft(spectrum, axis=axis))


def even(a: np.ndarray) -> np.ndarray:
    return (a - a.mean()) / a.std()


long = even(smear(smear(rng.standard_normal((SIZE, SIZE)), 240, 1), 4, 0))
short = even(smear(smear(rng.standard_normal((SIZE, SIZE)), 60, 1), 5, 0))
grain = even(rng.standard_normal((SIZE, SIZE)))
metal = np.clip(even(0.62 * long + 0.33 * short + 0.06 * grain) / 2.6, -1, 1)
alpha = (np.abs(metal) * STRENGTH).astype(np.uint8)
light = np.where(metal > 0, 255, 0).astype(np.uint8)
image = Image.fromarray(np.dstack([light, light, light, alpha]), "RGBA")
out = Path(__file__).parent.parent / "brand" / "texture" / "brushed.webp"
image.save(out, quality=30, alpha_quality=45, method=6)
print(out.stat().st_size // 1024, "KB")
