"""Provisional reference-view RGB-D surface with second-view depth consistency."""
import hashlib
import numpy as np


def dense_surface(images, depths, intrinsics, pose, *, evidence_kind, stride=8):
    if evidence_kind not in ('synthetic', 'unverified_reference'):
        raise ValueError('evidence_kind')
    if type(stride) is not int or not 4 <= stride <= 32:
        raise ValueError('stride')
    if any(len(v) != 2 for v in (images, depths, intrinsics)):
        raise ValueError('view_count')
    for image, depth, k in zip(images, depths, intrinsics):
        if not isinstance(image, np.ndarray) or image.dtype != np.uint8 or image.ndim != 3 or image.shape[2] != 3 or not all(64 <= n <= 1920 for n in image.shape[:2]):
            raise ValueError('rgb_image')
        if not isinstance(depth, np.ndarray) or depth.shape != image.shape[:2] or depth.dtype.kind != 'f':
            raise ValueError('depth_shape')
        h, w = depth.shape
        if k.get('depthKind') != 'metric_camera_z' or k.get('poseVerified') is not False:
            raise ValueError('depth_contract')
        fx, fy, cx, cy = (k.get(n) for n in ('fx','fy','cx','cy'))
        if not all(type(x) in (int,float) and np.isfinite(x) for x in (fx,fy,cx,cy)) or not (1 <= fx <= 100000 and 1 <= fy <= 100000 and 0 <= cx < w and 0 <= cy < h):
            raise ValueError('intrinsics')
    r, t = np.asarray(pose.get('rotation'),dtype=float), np.asarray(pose.get('translationM'),dtype=float)
    if r.shape != (3,3) or t.shape != (3,) or not np.isfinite(r).all() or not np.isfinite(t).all() or np.max(np.abs(t)) > 10000 or not np.allclose(r.T@r,np.eye(3),atol=1e-6,rtol=0) or abs(np.linalg.det(r)-1)>1e-6:
        raise ValueError('pose')
    h,w=depths[0].shape
    ys,xs=np.arange(1,h-1,stride),np.arange(1,w-1,stride)
    if len(ys)*len(xs)>30000:
        raise ValueError('sample_budget')
    u,v=np.meshgrid(xs,ys); u,v=u.ravel(),v.ravel()
    z=depths[0][v,u].astype(float)
    valid=np.isfinite(z)&(z>=.1)&(z<=1000)
    for dy in (-1,0,1):
        for dx in (-1,0,1):
            near=depths[0][v+dy,u+dx]
            valid &= np.isfinite(near)&(np.abs(near-z)<=.03*z)
    k=intrinsics[0]; m=intrinsics[1]
    p=np.column_stack(((u-k['cx'])*z/k['fx'],(k['cy']-v)*z/k['fy'],z))
    q=(p-t)@r
    valid &= np.isfinite(q).all(axis=1)&(q[:,2]>=.1)&(q[:,2]<=1000)
    candidates=np.flatnonzero(valid)
    q=q[candidates]
    mx=np.rint(q[:,0]*m['fx']/q[:,2]+m['cx']).astype(np.int64)
    my=np.rint(m['cy']-q[:,1]*m['fy']/q[:,2]).astype(np.int64)
    mh,mw=depths[1].shape
    inside=(mx>=1)&(mx<mw-1)&(my>=1)&(my<mh-1)
    candidates,mx,my,q=candidates[inside],mx[inside],my[inside],q[inside]
    observed=depths[1][my,mx].astype(float)
    good=np.isfinite(observed)&(observed>=.1)&(observed<=1000)&(np.abs(observed-q[:,2])<=np.maximum(.02,.01*q[:,2]))
    for dy in (-1,0,1):
        for dx in (-1,0,1):
            near=depths[1][my+dy,mx+dx]
            good &= np.isfinite(near)&(np.abs(near-observed)<=.03*observed)
    kept=candidates[good]
    index=np.full(len(u),-1,dtype=int);index[kept]=np.arange(len(kept))
    index=index.reshape(len(ys),len(xs))
    verts=p[kept]; triangles=[]
    # Require every pixel in the source grid cell to support the local surface;
    # checking corners alone would bridge a missing strip between samples.
    for i in range(len(ys)-1):
        for j in range(len(xs)-1):
            a,b,c,d=(int(index[ii,jj]) for ii,jj in ((i,j),(i+1,j),(i+1,j+1),(i,j+1)))
            if min(a,b,c,d)<0: continue
            patch=depths[0][ys[i]:ys[i+1]+1,xs[j]:xs[j+1]+1]
            lo=float(np.min(verts[[a,b,c,d],2]));hi=float(np.max(verts[[a,b,c,d],2]))
            if not np.isfinite(patch).all() or hi-lo>max(.02,.02*lo) or np.min(patch)<lo-max(.02,.02*lo) or np.max(patch)>hi+max(.02,.02*lo): continue
            triangles.extend(((a,b,c),(a,c,d)))
    return {'schema':'evercraft.spatial-perception.dense-surface-preview.v1','evidenceKind':evidence_kind,
            'sampleCount':len(u),'vertexCount':len(kept),'triangleCount':len(triangles),
            'verticesM':verts.tolist(),'vertexRGB':images[0][v[kept],u[kept]].tolist(),
            'referencePixels':np.column_stack((u[kept],v[kept])).tolist(),'triangles':triangles,
            'rgbArraySha256':[hashlib.sha256(im.tobytes()).hexdigest() for im in images],
            'depthArraySha256':[hashlib.sha256(d.tobytes()).hexdigest() for d in depths],
            'sourceMediaVerified':False,'poseVerified':False,'metricAccuracyVerified':False,
            'geometryReconstructed':False,'textureVerified':False,'collisionAuthority':False,
            'persistenceAuthorized':False,'reviewRequired':True}


def build_dense_review(images, depths, intrinsics, *, evidence_kind, stride=8):
    import cv2
    from metric_fusion_packet import build_fusion_packet
    # Reject malformed RGB inputs before OpenCV allocation/conversion.
    if len(images)!=2 or any(not isinstance(im,np.ndarray) or im.dtype!=np.uint8 or im.ndim!=3 or im.shape[2]!=3 or not all(64<=n<=1920 for n in im.shape[:2]) for im in images):
        raise ValueError('rgb_image')
    packet=build_fusion_packet([cv2.cvtColor(im,cv2.COLOR_RGB2GRAY) for im in images],depths,intrinsics,evidence_kind=evidence_kind)
    preview=dense_surface(images,depths,intrinsics,packet['registration']['pose'],evidence_kind=evidence_kind,stride=stride)
    return {'schema':'evercraft.spatial-perception.dense-review.v1','registrationPacket':packet,'surface':preview,'persistenceAuthorized':False,'reviewRequired':True}
