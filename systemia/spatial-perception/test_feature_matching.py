import unittest
try:
    import cv2
    import numpy as np
except ImportError:
    cv2 = np = None
if cv2 is not None:
    from feature_matching import match_images


def fixture():
    rng = np.random.default_rng(871)
    a = np.zeros((480, 640), np.uint8)
    for _ in range(350):
        x, y = rng.integers([40, 40], [600, 440])
        r = int(rng.integers(3, 13))
        cv2.circle(a, (int(x), int(y)), r, int(rng.integers(65, 256)), -1)
    b = cv2.warpAffine(a, np.float32([[1, 0, 17], [0, 1, -9]]), (640, 480))
    return a, b


@unittest.skipIf(cv2 is None, "scientific runtime unavailable; required in synthetic CI lane")
class FeatureMatchingTests(unittest.TestCase):
    def test_translation(self):
        a, b = fixture()
        receipt = match_images(a, b)
        delta = np.array([np.subtract(m['movingPx'], m['referencePx']) for m in receipt['matches']])
        errors = np.linalg.norm(delta - [17, -9], axis=1)
        self.assertLessEqual(receipt['referenceFeatureCount'], 1200)
        self.assertLessEqual(receipt['movingFeatureCount'], 1200)
        self.assertGreater(len(delta), 60)
        self.assertGreater(float(np.mean(errors <= 2)), 0.85)
        self.assertFalse(receipt['poseVerified'])
        self.assertFalse(receipt['persistenceAuthorized'])

    def test_blank(self):
        a = np.zeros((128, 128), np.uint8)
        self.assertEqual(match_images(a, a)['matches'], [])

    def test_invalid(self):
        a, b = fixture()
        for bad in (b.astype(float), b[:, :, None], b[:32], b[:, :500]):
            with self.assertRaises(ValueError):
                match_images(a, bad)
        with self.assertRaises(ValueError):
            match_images(a, b, max_features=100000)
        with self.assertRaises(ValueError):
            match_images(a, b, ratio=float('nan'))

    def test_no_mutation(self):
        a, b = fixture()
        a0, b0 = a.copy(), b.copy()
        match_images(a, b)
        self.assertTrue(np.array_equal(a, a0))
        self.assertTrue(np.array_equal(b, b0))


if __name__ == '__main__':
    unittest.main()
