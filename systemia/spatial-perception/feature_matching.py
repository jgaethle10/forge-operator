"""Bounded local image correspondence candidates; no pose or identity authority."""
import math
import hashlib
import cv2
import numpy as np


def match_images(reference, moving, *, max_features=1200, ratio=0.75):
    for image in (reference, moving):
        if (not isinstance(image, np.ndarray) or image.dtype != np.uint8
                or image.ndim != 2 or not all(64 <= n <= 1920 for n in image.shape)):
            raise ValueError('invalid_grayscale_image')
    if reference.shape != moving.shape:
        raise ValueError('mixed_dimensions')
    if type(max_features) is not int or not 32 <= max_features <= 2000:
        raise ValueError('invalid_feature_budget')
    if isinstance(ratio, bool) or not isinstance(ratio, (int, float)) or not 0.5 <= ratio <= 0.85:
        raise ValueError('invalid_ratio')
    orb = cv2.ORB_create(nfeatures=max_features)
    kp_a, desc_a = orb.detectAndCompute(reference, None)
    kp_b, desc_b = orb.detectAndCompute(moving, None)
    # ORB may return slightly more than its requested feature count.
    kp_a, kp_b = kp_a[:max_features], kp_b[:max_features]
    desc_a = None if desc_a is None else desc_a[:max_features]
    desc_b = None if desc_b is None else desc_b[:max_features]
    matcher = cv2.BFMatcher(cv2.NORM_HAMMING)

    def candidates(a, b):
        if a is None or b is None or len(b) < 2:
            return {}
        return {pair[0].queryIdx: pair[0] for pair in matcher.knnMatch(a, b, k=2)
                if len(pair) == 2 and pair[0].distance < ratio * pair[1].distance}

    forward = candidates(desc_a, desc_b)
    reverse = candidates(desc_b, desc_a)
    matches = []
    for i, m in sorted(forward.items()):
        back = reverse.get(m.trainIdx)
        if back is None or back.trainIdx != i:
            continue
        a, b = kp_a[i].pt, kp_b[m.trainIdx].pt
        if not all(math.isfinite(v) for v in (*a, *b)):
            continue
        matches.append({'referencePx': list(a), 'movingPx': list(b),
                        'hammingDistance': float(m.distance)})
    return {'schema': 'evercraft.spatial-perception.image-matches.v1',
            'imageShape': list(reference.shape), 'matches': matches,
            'referencePixelSha256': hashlib.sha256(reference.tobytes()).hexdigest(),
            'movingPixelSha256': hashlib.sha256(moving.tobytes()).hexdigest(),
            'referenceFeatureCount': len(kp_a), 'movingFeatureCount': len(kp_b),
            'opencvVersion': cv2.__version__, 'matchIdentityVerified': False,
            'sourceMediaVerified': False, 'poseVerified': False,
            'metricAccuracyVerified': False, 'persistenceAuthorized': False,
            'reviewRequired': True}
