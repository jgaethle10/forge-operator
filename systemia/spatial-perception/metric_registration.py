"""Local, provisional metric registration from matched grayscale pixels and supplied Z depth."""
import hashlib
import numpy as np


def lift_matches(receipt, images, depths, intrinsics):
    if receipt.get('schema') != 'evercraft.spatial-perception.image-matches.v1':
        raise ValueError('match_schema')
    if len(images) != 2 or len(depths) != 2 or len(intrinsics) != 2:
        raise ValueError('view_count')
    for i, (image, depth, k) in enumerate(zip(images, depths, intrinsics)):
        if (not isinstance(image, np.ndarray) or image.dtype != np.uint8 or image.ndim != 2
                or list(image.shape) != receipt.get('imageShape') or not all(64 <= n <= 1920 for n in image.shape)):
            raise ValueError('image_shape')
        key = ('referencePixelSha256', 'movingPixelSha256')[i]
        if hashlib.sha256(image.tobytes()).hexdigest() != receipt.get(key):
            raise ValueError('pixel_digest')
        if not isinstance(depth, np.ndarray) or depth.shape != image.shape or depth.dtype.kind != 'f':
            raise ValueError('depth_shape')
        if k.get('depthKind') != 'metric_camera_z' or k.get('poseVerified') is not False:
            raise ValueError('depth_contract')
        fx, fy, cx, cy = [k.get(n) for n in ('fx', 'fy', 'cx', 'cy')]
        if not all(type(n) in (int, float) and np.isfinite(n) for n in (fx, fy, cx, cy)) or not (
                1 <= fx <= 100000 and 1 <= fy <= 100000 and 0 <= cx < image.shape[1] and 0 <= cy < image.shape[0]):
            raise ValueError('intrinsics')
    rows = receipt.get('matches')
    if not isinstance(rows, list) or len(rows) > 2000:
        raise ValueError('match_budget')
    points = [[], []]
    ids, seen = [], [set(), set()]
    for idx, row in enumerate(rows):
        pair, pixels = [], []
        for i, key in enumerate(('referencePx', 'movingPx')):
            xy = row.get(key) if isinstance(row, dict) else None
            if not isinstance(xy, list) or len(xy) != 2 or not all(type(n) in (int, float) and np.isfinite(n) for n in xy):
                raise ValueError('invalid_pixel')
            u, v = xy
            depth, k = depths[i], intrinsics[i]
            h, w = depth.shape
            x, y = round(u), round(v)
            if not (1 <= x < w-1 and 1 <= y < h-1):
                break
            patch = depth[y-1:y+2, x-1:x+2]
            z = float(depth[y, x])
            if not np.isfinite(patch).all() or not 0.1 <= z <= 1000 or np.max(np.abs(patch-z)) > 0.03*z:
                break
            if (x, y) in seen[i]:
                break
            pair.append([(u-k['cx'])*z/k['fx'], (k['cy']-v)*z/k['fy'], z])
            pixels.append((x, y))
        if len(pair) == 2:
            ids.append(idx)
            for i in range(2):
                points[i].append(pair[i])
                seen[i].add(pixels[i])
    return np.asarray(points[0]).reshape(-1, 3), np.asarray(points[1]).reshape(-1, 3), ids


def robust_pose(reference, moving, *, tolerance_m=0.025):
    if not isinstance(reference, np.ndarray) or not isinstance(moving, np.ndarray) or reference.shape != moving.shape or reference.ndim != 2 or reference.shape[1] != 3 or not 24 <= len(reference) <= 2000:
        raise ValueError('pair_shape')
    if not all(p.dtype.kind == 'f' and np.isfinite(p).all() and np.max(np.abs(p)) <= 10000 and np.min(p[:, 2]) > 0 for p in (reference, moving)):
        raise ValueError('invalid_points')
    if not all(len(np.unique(p, axis=0)) == len(p) for p in (reference, moving)):
        raise ValueError('duplicate_points')
    if type(tolerance_m) not in (int, float) or not 0.005 <= tolerance_m <= 0.1:
        raise ValueError('invalid_tolerance')
    rng = np.random.default_rng(2718)
    order = rng.permutation(len(reference))
    check, fit = order[:max(8, len(order)//4)], order[max(8, len(order)//4):]

    def solve(idx, volumetric=False):
        a, b = reference[idx], moving[idx]
        ac, bc = a-a.mean(axis=0), b-b.mean(axis=0)
        for p in (ac, bc):
            singular = np.linalg.svd(p, compute_uv=False) / np.sqrt(len(idx))
            if singular[1] < 0.025 or (volumetric and singular[2] < 0.025):
                raise ValueError('degenerate_geometry')
        u, _, vt = np.linalg.svd(bc.T @ ac)
        correction = np.eye(3)
        correction[2, 2] = np.linalg.det(vt.T @ u.T)
        r = vt.T @ correction @ u.T
        t = a.mean(axis=0)-r @ b.mean(axis=0)
        return r, t

    def errors(r, t, idx):
        return np.linalg.norm(moving[idx] @ r.T + t-reference[idx], axis=1)

    best = None
    for _ in range(384):
        try:
            r, t = solve(rng.choice(fit, 3, replace=False))
        except ValueError:
            continue
        residual = errors(r, t, fit)
        mask = residual <= tolerance_m
        score = (int(mask.sum()), -float(residual[mask].sum()))
        if best is None or score > best[0]:
            best = (score, fit[mask])
    if best is None or best[0][0] < max(12, 0.7*len(fit)):
        raise ValueError('fit_consensus')
    r, t = solve(best[1], volumetric=True)
    fit_error, check_error = errors(r, t, fit), errors(r, t, check)
    fit_ok, check_ok = fit_error <= tolerance_m, check_error <= tolerance_m
    if fit_ok.sum() < max(12, 0.7*len(fit)) or check_ok.sum() < max(6, 0.7*len(check)):
        raise ValueError('heldout_consensus')
    # Check geometry must also span depth; never refit using the check set.
    solve(check[check_ok], volumetric=True)
    return {'schema': 'evercraft.spatial-perception.metric-consensus-preview.v1',
            'pose': {'rotation': r.tolist(), 'translationM': t.tolist()},
            'fitIndices': fit.tolist(), 'checkIndices': check.tolist(),
            'fitInlierIndices': fit[fit_ok].tolist(), 'checkInlierIndices': check[check_ok].tolist(),
            'checkResidualsM': check_error.tolist(), 'checkInlierRmseM': float(np.sqrt(np.mean(check_error[check_ok]**2))),
            'toleranceM': tolerance_m, 'poseVerified': False, 'sourceMediaVerified': False,
            'metricAccuracyVerified': False, 'persistenceAuthorized': False, 'reviewRequired': True}
