"""Visual policies for opaque sRGB fixtures. No image registration or frame search."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
from suite import require, sha


def filename(n):
    return 'frame-%04d.png'%n


def load_image(path, size, allow_clear=False):
    with Image.open(path) as im:
        require(im.mode=='RGBA' and im.format=='PNG', (path,'expected RGBA PNG'))
        require(list(im.size)==list(size), (path,'unexpected resolution',im.size,size))
        data=np.asarray(im,dtype=np.int16)
    require(allow_clear or (data!=data[0,0]).any(), (path,'uniform frame'))
    return data


def digest(a):
    return sha(a.astype(np.uint8).tobytes())


def viewport(s):
    """Compute target pixels from the declared screen, independently of the host."""
    w,h=s['size']
    x,y=(int(c*s['dpr']+.5) for c in s['screen'])
    scale=min(x/w,y/h)
    left=(x-w*scale)/2
    top=(y-h*scale)/2
    if s.get('aspect')=='ignore':left=top=0
    compact=lambda v:int(v) if int(v)==v else v
    return compact(scale),compact(left),compact(top),x,y


def centers(data):
    g=data[:,:,1].astype(float)
    weight=np.maximum(g-g[0,0],0)
    mass=weight.sum()
    if mass==0:
        return None
    return np.array([(weight.sum(axis=0)*np.arange(g.shape[1])).sum(),
                     (weight.sum(axis=1)*np.arange(g.shape[0])).sum()])/mass


def flat(policy, ref, actual, scale):
    rgb=ref[:,:,:3].astype(np.uint8)
    im=Image.fromarray(rgb)
    low=np.asarray(im.filter(ImageFilter.MinFilter(3)),dtype=np.int16)
    high=np.asarray(im.filter(ImageFilter.MaxFilter(3)),dtype=np.int16)
    mismatch=((actual[:,:,:3]<low-1)|(actual[:,:,:3]>high+1)).any(axis=2)
    reasons=['shape-or-fill'] if mismatch.any() else []
    offsets=[]
    for box in policy['regions']:
        sx,sy=scale if isinstance(scale,tuple) else (scale,scale)
        x,y,r,b=[int(v*k+.5) for v,k in zip(box,[sx,sy,sx,sy])]
        a=centers(ref[y:b,x:r])
        c=centers(actual[y:b,x:r])
        if a is None and c is None:
            offsets.append(None)
            continue
        if a is None or c is None:
            reasons.append('presence')
            offsets.append(None)
            continue
        diff=float(np.max(np.abs(a-c)))
        offsets.append(round(diff,6))
        if diff>0.5:
            reasons.append('centroid')
    return mismatch,reasons,dict(centroid_px=offsets)


def pixel(policy, ref, actual, scale):
    mismatch=(np.abs(ref[:,:,:3]-actual[:,:,:3])>1).any(axis=2)
    return mismatch,([policy['kind']] if mismatch.any() else []),{}


POLICIES={'flat':flat, 'texture':pixel, 'pixel':pixel}


def cross(s, expected, actual, diff_path=None):
    scale,l,t,w,h=viewport(s)
    native=s['compare'].get('reference')=='native'
    expected_size=(h,w) if native else (s['size'][1],s['size'][0])
    require(expected.shape==(*expected_size,4) and actual.shape==(h,w,4),'wrong viewport')
    require((expected[:,:,3]==255).all(),'this set of policies expects opaque reference frames')
    # Only project the reference with the prescribed transform. We never
    # re-register, warp or search the actual frame to minimize the error.
    require(int(l)==l and int(t)==t,'visual fixtures require pixel-aligned outer borders')
    l,t=int(l),int(t)
    u,v=s['size']
    if s.get('aspect')=='ignore':scale=(w/u,h/v)
    if native:
        require(not l and not t,'native comparison cannot synthesize borders')
        ref=expected
    elif type(scale) is int:
        ref=np.repeat(np.repeat(expected,scale,axis=0),scale,axis=1) if scale!=1 else expected
    else:
        sx,sy=scale if isinstance(scale,tuple) else (scale,scale)
        ix=np.minimum(((np.arange(w-2*l)+.5)/sx).astype(int),u-1)
        iy=np.minimum(((np.arange(h-2*t)+.5)/sy).astype(int),v-1)
        ref=expected[iy[:,None],ix]
    region=np.s_[t:t+ref.shape[0],l:l+ref.shape[1]]
    candidate=actual[region]
    policy=s['compare']
    wrong,why,detail=POLICIES[policy['kind']](policy,ref,candidate,scale)
    bad=(actual!=[16,24,32,255]).any(axis=2)
    bad[region]=False
    if bad.any():
        why.append('letterbox')
    alpha=ref[:,:,3]!=candidate[:,:,3]
    if alpha.any():
        why.append('alpha')
    bad[region]=wrong|alpha
    delta=np.max(np.abs(ref-candidate),axis=2)
    if diff_path is not None:
        # This diagnostic is a numeric error map. Red means rejected, gray shows
        # the tolerated rasterization differences, one-level color noise is black.
        mask=np.zeros((h,w,3),dtype=np.uint8)
        mask[region]=np.clip((delta[:,:,None]-1)*2,0,148)
        mask[bad]=[255,76,33]
        if 'centroid' in why and not bad.any():
            mask[region][delta>1]=[255,175,48]
        diff_path.parent.mkdir(parents=True,exist_ok=True)
        Image.fromarray(mask).save(diff_path)
    y,x=np.where(bad)
    bbox=[int(x.min()),int(y.min()),int(x.max()+1),int(y.max()+1)] if len(y) else None
    return dict(detail, reasons=sorted(set(why)), rejected_pixels=int(bad.sum()),
                over_one=int((delta>1).sum()), bounds=bbox,peak=int(delta.max()),
                reference=digest(expected),actual=digest(actual))


def same_backend(s, source, actual, out=None):
    failures=[]
    for n in s['capture']:
        f=filename(n)
        for folder in (source,actual):
            require((folder/f).is_file(), (folder,'missing '+f))
        size=viewport(s)[-2:]
        a=load_image(source/f,size)
        b=load_image(actual/f,size,True)
        if not np.array_equal(a,b):
            failures.append(n)
            if out:
                out.mkdir(parents=True,exist_ok=True)
                mask=(a!=b).any(axis=2).astype(np.uint8)*255
                Image.fromarray(mask).save(out/f)
    return failures
