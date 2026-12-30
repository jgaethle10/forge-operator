import io
import unittest
from PIL import Image, PngImagePlugin
from normalize_photo import normalize, MAX_INPUT, MAX_OUTPUT, MAX_SIDE


def fixture(fmt='PNG', size=(2000, 1000), **kwargs):
    b = io.BytesIO()
    Image.new('RGB', size, 'orange').save(b, fmt, **kwargs)
    return b.getvalue()


class NormalizePhotoTests(unittest.TestCase):
    def test_resize_and_jpeg(self):
        result = normalize(fixture())
        self.assertLessEqual(len(result), MAX_OUTPUT)
        with Image.open(io.BytesIO(result)) as im:
            self.assertEqual(im.format, 'JPEG')
            self.assertEqual(im.size, (MAX_SIDE, MAX_SIDE // 2))
            self.assertEqual(im.mode, 'RGB')

    def test_strip_metadata(self):
        info = PngImagePlugin.PngInfo()
        info.add_text('private_location', 'SYNTHETIC_PRIVATE_METADATA')
        result = normalize(fixture(pnginfo=info))
        self.assertNotIn(b'SYNTHETIC_PRIVATE_METADATA', result)
        with Image.open(io.BytesIO(result)) as im:
            self.assertFalse(im.getexif())
            self.assertNotIn('icc_profile', im.info)

    def test_exif_orientation_applied_then_removed(self):
        exif = Image.Exif()
        exif[274] = 6
        result = normalize(fixture('JPEG', (80, 40), exif=exif))
        with Image.open(io.BytesIO(result)) as im:
            self.assertEqual(im.size, (40, 80))
            self.assertFalse(im.getexif())

    def test_bad_inputs(self):
        for raw in (b'', b'not an image', b'x' * (MAX_INPUT + 1), fixture()[:50], fixture('GIF')):
            with self.subTest(length=len(raw)), self.assertRaises(Exception):
                normalize(raw)

    def test_large_dimensions(self):
        with self.assertRaises(ValueError):
            normalize(fixture(size=(5000, 5000)))

    def test_animated_rejected(self):
        b = io.BytesIO()
        Image.new('RGB', (8, 8), 'red').save(b, 'PNG', save_all=True,
            append_images=[Image.new('RGB', (8, 8), 'blue')], duration=100)
        with self.assertRaises(ValueError):
            normalize(b.getvalue())


if __name__ == '__main__':
    unittest.main()
