import unittest
import json
import shutil
import subprocess
from pathlib import Path
try:
    import numpy as np
    import cv2
except ImportError:
    np=cv2=None
if np is not None:
    from dense_surface import dense_surface,build_dense_review


@unittest.skipIf(np is None,'scientific runtime required')
class DenseSurfaceTests(unittest.TestCase):
    def fixture(self):
        a=np.zeros((96,128,3),np.uint8); a[:]=[210,60,12]
        d=np.full(a.shape[:2],2.,np.float32)
        k={'fx':100,'fy':100,'cx':63.5,'cy':47.5,'depthKind':'metric_camera_z','poseVerified':False}
        pose={'rotation':np.eye(3).tolist(),'translationM':[0,0,0]}
        return a,d,k,pose

    def test_plane_color_and_counts(self):
        a,d,k,p=self.fixture();r=dense_surface([a,a],[d,d],[k,k],p,evidence_kind='synthetic')
        self.assertEqual(r['vertexCount'],192);self.assertEqual(r['triangleCount'],330)
        self.assertEqual(r['vertexRGB'][0],[210,60,12]);self.assertFalse(r['persistenceAuthorized'])

    def test_second_view_occlusion(self):
        a,d,k,p=self.fixture();other=d.copy();other[:,40:80]=1
        r=dense_surface([a,a],[d,other],[k,k],p,evidence_kind='synthetic')
        self.assertLess(r['vertexCount'],192)
        self.assertTrue(all(not 40<=u<80 for u,v in r['referencePixels']))
        self.assertLess(r['triangleCount'],330)

    def test_missing_strip_between_grid_samples(self):
        a,d,k,p=self.fixture();d[:,5]=np.nan
        r=dense_surface([a,a],[d,d],[k,k],p,evidence_kind='synthetic')
        self.assertEqual(r['vertexCount'],192);self.assertEqual(r['triangleCount'],308)

    def test_reflected_pose_and_relative_depth_rejected(self):
        a,d,k,p=self.fixture();p['rotation'][2][2]=-1
        with self.assertRaisesRegex(ValueError,'pose'):
            dense_surface([a,a],[d,d],[k,k],p,evidence_kind='synthetic')
        with self.assertRaisesRegex(ValueError,'depth_contract'):
            dense_surface([a,a],[d,d],[dict(k,depthKind='relative'),k],p,evidence_kind='synthetic')

    def test_automatic_pipeline(self):
        rng=np.random.default_rng(871);a=np.zeros((480,640),np.uint8);b=a.copy();d=np.zeros(a.shape,np.float32)
        for y0,z,shift in [(0,2,18),(160,3,12),(320,4,9)]:
            band=a[y0:y0+160]
            for _ in range(160):
                x,y=rng.integers([40,25],[600,135]);cv2.circle(band,(int(x),int(y)),int(rng.integers(3,10)),int(rng.integers(65,256)),-1)
            b[y0:y0+160]=cv2.warpAffine(band,np.float32([[1,0,-shift],[0,1,0]]),(640,160));d[y0+15:y0+145]=z
        k={'fx':300,'fy':300,'cx':319.5,'cy':239.5,'depthKind':'metric_camera_z','poseVerified':False}
        r=build_dense_review([cv2.cvtColor(x,cv2.COLOR_GRAY2RGB) for x in (a,b)],[d,d],[k,k],evidence_kind='synthetic')
        s=r['surface'];self.assertGreater(s['vertexCount'],3000);self.assertGreater(s['triangleCount'],5000)
        self.assertFalse(s['metricAccuracyVerified']);self.assertEqual(len(s['vertexRGB']),s['vertexCount'])
        print('DENSE',s['sampleCount'],s['vertexCount'],s['triangleCount'],len(r['registrationPacket']['matchIndices']))
        if shutil.which('node') is None:
            self.skipTest('Node required for dense browser import and export')
        script = """
import fs from 'node:fs';
import {inspectDenseReview,exportDensePly} from './public/worlds/perception-lab/dense-review.mjs';
import {proposeReconstructedAsset,verifyReconstructedAssetProposal} from './systemia/world-engine/reconstructed-asset-review.mjs';
const packet=JSON.parse(fs.readFileSync(0,'utf8'));
const r=inspectDenseReview(packet),ply=exportDensePly(packet);
const lines=ply.trimEnd().split('\\n'),end=lines.indexOf('end_header');
if(end<0 || lines.length-end-1!==r.vertexCount+r.triangleCount) throw Error('PLY row count');
const candidate=proposeReconstructedAsset(packet,{worldId:'synthetic-review',baseWorldDigest:'1'.repeat(64),baseAssetManifestDigest:'2'.repeat(64)});
if(candidate.ply!==ply || !verifyReconstructedAssetProposal(packet,candidate.proposal,ply) || candidate.proposal.transaction!==null || candidate.proposal.assetCandidate.provenance.rightsState!=='unknown') throw Error('asset proposal handoff');
console.log(JSON.stringify({vertices:r.vertexCount,triangles:r.triangleCount,firstColor:r.vertices[0].rgb,persistence:r.persistenceAuthorized,bytes:Buffer.byteLength(ply),assetSha256:candidate.proposal.assetCandidate.sha256,assetStatus:candidate.proposal.reviewStatus}));
"""
        proc=subprocess.run(['node','--input-type=module','-e',script],input=json.dumps(r,allow_nan=False),text=True,capture_output=True,check=True,timeout=30,cwd=Path(__file__).resolve().parents[2])
        review=json.loads(proc.stdout)
        self.assertEqual(review['vertices'],s['vertexCount'])
        self.assertEqual(review['triangles'],s['triangleCount'])
        self.assertEqual(review['firstColor'],s['vertexRGB'][0])
        self.assertFalse(review['persistence'])
        self.assertEqual(review['assetStatus'],'held_for_review')
        self.assertEqual(len(review['assetSha256']),64)
        print('DENSE_PLY',review)


if __name__=='__main__': unittest.main()
