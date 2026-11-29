"""Create an inert, local review packet from the existing vision pipeline."""
import hashlib
from feature_matching import match_images
from metric_registration import lift_matches, robust_pose


def build_fusion_packet(images, depths, intrinsics, *, evidence_kind, tolerance_m=0.025):
    if evidence_kind not in ('synthetic', 'unverified_reference'):
        raise ValueError('evidence_kind')
    if len(images) != 2 or len(depths) != 2 or len(intrinsics) != 2:
        raise ValueError('view_count')
    matches = match_images(*images)
    a, b, ids = lift_matches(matches, images, depths, intrinsics)
    registration = robust_pose(a, b, tolerance_m=tolerance_m)
    return {
        'schema': 'evercraft.spatial-perception.metric-fusion-input.v1',
        'evidenceKind': evidence_kind,
        'imageShape': matches['imageShape'],
        'pixelSha256': [matches['referencePixelSha256'], matches['movingPixelSha256']],
        'depthArraySha256': [hashlib.sha256(d.tobytes()).hexdigest() for d in depths],
        'depthDtypes': [str(d.dtype) for d in depths],
        'intrinsics': [{key: k[key] for key in ('fx', 'fy', 'cx', 'cy', 'depthKind', 'poseVerified')} for k in intrinsics],
        'matchCount': len(matches['matches']),
        'matchIndices': ids,
        'referencePointsM': a.tolist(),
        'movingPointsM': b.tolist(),
        'registration': registration,
        'sourceMediaVerified': False,
        'poseVerified': False,
        'metricAccuracyVerified': False,
        'persistenceAuthorized': False,
        'reviewRequired': True,
    }
