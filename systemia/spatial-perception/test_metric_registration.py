import unittest
try:
    import cv2
    import numpy as np
except ImportError:
    cv2 = np = None
if cv2 is not None:
    from feature_matching import match_images
    from metric_registration import lift_matches, robust_pose


@unittest.skipIf(cv2 is None, 'scientific runtime required in synthetic CI lane')
class MetricRegistrationTests(unittest.TestCase):
    def test_contaminated_metric_matches(self):
        rng = np.random.default_rng(713)
        a = rng.uniform([-1, -1, 2], [1, 1, 4], (100, 3))
        angle = .3
        c, s = np.cos(angle), np.sin(angle)
        r = np.array([[c,-s,0],[s,c,0],[0,0,1]])
        t = np.array([.2,-.1,.3])
        b = (a-t) @ r + rng.normal(0, .001, a.shape)
        b[:20] = rng.uniform([-1,-1,2], [1,1,4], (20,3))
        result = robust_pose(a,b)
        self.assertLess(np.linalg.norm(np.array(result['pose']['translationM'])-t), .005)
        self.assertLess(np.linalg.norm(np.array(result['pose']['rotation'])-r), .005)
        self.assertEqual(len(result['fitInlierIndices'])+len(result['checkInlierIndices']), 80)
        self.assertFalse(set(result['fitIndices']) & set(result['checkIndices']))
        self.assertFalse(result['poseVerified'])

    def test_automatic_image_to_metric_registration(self):
        rng = np.random.default_rng(871)
        a = np.zeros((480,640),np.uint8)
        b = a.copy()
        depth = np.zeros(a.shape,np.float32)
        for y0,z,shift in [(0,2,18),(160,3,12),(320,4,9)]:
            band = a[y0:y0+160]
            for _ in range(160):
                x,y = rng.integers([40,25],[600,135])
                cv2.circle(band,(int(x),int(y)),int(rng.integers(3,10)),int(rng.integers(65,256)),-1)
            b[y0:y0+160] = cv2.warpAffine(band,np.float32([[1,0,-shift],[0,1,0]]),(640,160))
            depth[y0+15:y0+145] = z
        k = {'fx':300,'fy':300,'cx':319.5,'cy':239.5,'depthKind':'metric_camera_z','poseVerified':False}
        receipt = match_images(a,b)
        p,q,ids = lift_matches(receipt,[a,b],[depth,depth],[k,k])
        result = robust_pose(p,q)
        self.assertGreater(len(ids),100)
        self.assertLess(np.linalg.norm(np.array(result['pose']['translationM'])-[.12,0,0]),.015)
        self.assertLess(result['checkInlierRmseM'],.025)
        self.assertFalse(result['metricAccuracyVerified'])
        changed = a.copy(); changed[0,0] = 1
        with self.assertRaisesRegex(ValueError,'pixel_digest'):
            lift_matches(receipt,[changed,b],[depth,depth],[k,k])
        with self.assertRaisesRegex(ValueError,'depth_contract'):
            lift_matches(receipt,[a,b],[depth,depth],[dict(k,depthKind='relative'),k])
        print('SYNTHETIC',len(receipt['matches']),len(ids),len(result['fitInlierIndices']),len(result['checkInlierIndices']),result['pose']['translationM'],result['checkInlierRmseM'])

    def test_bad_geometry(self):
        rng = np.random.default_rng(73)
        a = rng.uniform([-1,-1,2],[1,1,4],(80,3))
        b = rng.uniform([-1,-1,2],[1,1,4],(80,3))
        with self.assertRaises(ValueError):
            robust_pose(a,b)
        a[:,2] = 2
        with self.assertRaisesRegex(ValueError,'degenerate_geometry'):
            robust_pose(a,a.copy())


if __name__ == '__main__':
    unittest.main()
