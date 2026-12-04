#!/usr/bin/env python3
"""Bounded private photo normalization. No network, persistent storage, or logging."""
import io
import sys
import warnings
from PIL import Image, ImageOps

MAX_INPUT = 4 * 1024 * 1024
MAX_OUTPUT = 512 * 1024
MAX_PIXELS = 24_000_000
MAX_SIDE = 1600
FORMATS = ('JPEG', 'PNG', 'WEBP')


def normalize(raw):
    if not isinstance(raw, bytes) or not 0 < len(raw) <= MAX_INPUT:
        raise ValueError('invalid_photo_size')
    with warnings.catch_warnings():
        warnings.simplefilter('error', Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(raw), formats=FORMATS) as probe:
            if probe.width * probe.height > MAX_PIXELS or getattr(probe, 'n_frames', 1) != 1:
                raise ValueError('invalid_photo_dimensions_or_frames')
            probe.verify()
        with Image.open(io.BytesIO(raw), formats=FORMATS) as photo:
            photo.load()
            oriented = ImageOps.exif_transpose(photo)
            oriented.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
            rgba = oriented.convert('RGBA')
            clean = Image.new('RGB', rgba.size, 'white')
            clean.paste(rgba, mask=rgba.getchannel('A'))
            for quality in (88, 78, 68, 55, 40):
                out = io.BytesIO()
                clean.save(out, format='JPEG', quality=quality, optimize=True)
                if out.tell() <= MAX_OUTPUT:
                    return out.getvalue()
    raise ValueError('normalized_photo_too_large')


def main():
    try:
        raw = sys.stdin.buffer.read(MAX_INPUT + 1)
        result = normalize(raw)
        sys.stdout.buffer.write(result)
        return 0
    except Exception:
        # Never echo filenames, EXIF, customer bytes, or parser exception details.
        sys.stderr.write('photo_rejected\n')
        return 2


if __name__ == '__main__':
    sys.exit(main())
