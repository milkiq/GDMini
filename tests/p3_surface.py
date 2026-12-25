"""Independently verify the pixels and CSS locations across one live resize session."""
from pathlib import Path
import json,math,sys,hashlib
import numpy as np
from PIL import Image

def check_images(folder):
    data=json.loads((folder/'resize.json').read_text('utf8'))
    expected=['wide','held','portrait-held','portrait-release','portrait-hit','odd','odd-hit','inset','inset-hit']
    assert data['passed'] and data['dpr']==1.25
    assert [r['name'] for r in data['records']]==expected
    assert {p.stem for p in folder.glob('*.png')}==set(expected)
    peak=0
    files={}
    for i,s in enumerate(data['records']):
        name=s['name']
        box=([0,0,640,288] if i<2 else [0,0,317,591] if i<5 else
             [0,0,777,333] if i<7 else [53,67,476,246])
        assert box==s['rect'],name
        ox,oy,cw,ch=box
        w,h=(int(n*data['dpr']+.5) for n in [cw,ch])
        assert s['backing']==[w,h],name
        scale=min(w/256,h/144)
        left,top=(w-256*scale)/2,(h-144*scale)/2
        path=folder/(name+'.png')
        files[path.name]=hashlib.sha256(path.read_bytes()).hexdigest()
        with Image.open(path) as image:
            assert image.size==(w,h) and image.mode=='RGBA',name
            pixels=np.asarray(image,dtype=np.int16)
        assert (pixels[:,:,3]==255).all(),name
        world=[152,88] if i<3 else [104,72]
        hud=[16,24,24,24,32,32,40,40,48][i]
        assert s['world']==world and s['hud']==hud,name
        for part,color,(x,y),size in [('token',[26,230,122],world,[64,32]),('flag',[245,82,31],[hud,16],[8,8])]:
            row=s[part]
            ys,xs=np.nonzero((np.abs(pixels[:,:,:3]-color)<=4).all(axis=2))
            l,t,r,b=int(xs.min()),int(ys.min()),int(xs.max())+1,int(ys.max())+1
            assert row['bounds']==[l,t,r,b] and len(ys)==(r-l)*(b-t),(name,part)
            assert max(abs(r-l-size[0]*scale),abs(b-t-size[1]*scale))<=2,(name,part)
            mx,my=(l+r)/2,(t+b)/2
            assert all(math.isclose(a,b,abs_tol=1e-8) for a,b in zip(
                row['cssCenter'],[ox+mx*cw/w,oy+my*ch/h])),(name,part)
            error=max(abs(mx-left-scale*x),abs(my-top-scale*y))
            assert error<=.5 and math.isclose(error,row['error'],abs_tol=1e-8),(name,part,error)
            peak=max(peak,error)
    assert math.isclose(peak,data['peak'],abs_tol=1e-8)
    return dict(passed=True,dpr=data['dpr'],browser=data['version'],max_physical_px=peak,pictures=files)

if __name__=='__main__':
    if not __debug__:raise SystemExit('Assertions required')
    print('PASS',check_images(Path(sys.argv[1]).resolve())['max_physical_px'])
