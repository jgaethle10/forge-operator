import json
import shutil
import subprocess
import unittest
from pathlib import Path
try:
    import cv2
    import numpy as np
except ImportError:
    cv2 = np = None
if cv2 is not None:
    from metric_fusion_packet import build_fusion_packet


@unittest.skipIf(cv2 is None or shutil.which('node') is None, 'scientific runtime and Node required')
class MetricFusionPacketTests(unittest.TestCase):
    def test_python_image_registration_to_worlds_fusion(self):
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
        packet = build_fusion_packet([a,b],[depth,depth],[k,k],evidence_kind='synthetic')
        script = """
import fs from 'node:fs';
import {fuseMetricPacket} from './public/worlds/perception-lab/metric-fusion-bridge.mjs';
const r=fuseMetricPacket(JSON.parse(fs.readFileSync(0,'utf8')));
console.log(JSON.stringify(r));
"""
        proc = subprocess.run(['node','--input-type=module','-e',script],input=json.dumps(packet,allow_nan=False),
                              capture_output=True,text=True,check=True,timeout=20,
                              cwd=Path(__file__).resolve().parents[2])
        review = json.loads(proc.stdout)
        expected = len(packet['registration']['fitInlierIndices']) + len(packet['registration']['checkInlierIndices'])
        self.assertGreater(expected,100)
        self.assertEqual(len(review['acceptedMatchIndices']),expected)
        self.assertEqual(review['fusion']['inputCount'],expected*2)
        self.assertGreater(review['fusion']['multiViewVoxelCount'],0)
        self.assertEqual(review['rejectedCount'],len(packet['matchIndices'])-expected)
        self.assertEqual(review['claimedDepthArraySha256'],packet['depthArraySha256'])
        self.assertFalse(review['geometryReconstructed'])
        self.assertFalse(review['persistenceAuthorized'])
        print('METRIC_FUSION',json.dumps({'matches':packet['matchCount'],'accepted':expected,
              'voxels':review['fusion']['pointCount'],'shared':review['fusion']['multiViewVoxelCount']}))


if __name__ == '__main__':
    unittest.main()
