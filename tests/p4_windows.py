"""Untouched project settings under stock Window, no fixed-viewport oracle overrides."""
from pathlib import Path
import os,shutil,subprocess,sys,tempfile
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME,CACHE,STOCK,PIN,stage,invoke,read,save,sha
from package_contract import check
FIXTURE=HOME/'compat/fixtures/godot-demo-projects/2d/pong'
SCREENS=((640,400),(1440,720),(1920,1080),(1280,1001))

def capture(folder):
    folder.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory(prefix='window-',dir=CACHE) as d:
        tmp=Path(d)
        src=tmp/'input'
        stage(FIXTURE,src)
        invoke(STOCK,src,tmp/'import',['--editor','--import'])
        shutil.copyfile(HOME/'tests/p4_window.gd',src/'__capture.gd')
        profile=tmp/'user'
        profile.mkdir()
        for w,h in SCREENS:
            tag=f'{w}x{h}'
            window=src/'.godot/window.json'
            image=src/'.godot/content.png'
            args=[STOCK,'--path',src,'--script','res://__capture.gd','--log-file',tmp/'run.log',
                  '--rendering-method','gl_compatibility','--audio-driver','Dummy',
                  '--position','-12000,-12000','--resolution',tag,
                  '--fixed-fps','60','--disable-vsync','--quit-after','6']
            proc=subprocess.run(args,cwd=src,capture_output=True,timeout=60,
                env=dict(os.environ,APPDATA=str(profile),LOCALAPPDATA=str(profile)),
                creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
            log=(proc.stdout+proc.stderr).decode('utf8','replace')
            check(not proc.returncode and 'ERROR:' not in log and PIN['editor_version'] in log
                  and window.is_file() and image.is_file(),log[-1200:])
            data=read(window)
            print(tag,data,flush=True)
            save(folder/(tag+'.json'),data)
            shutil.copyfile(image,folder/(tag+'.png'))
            window.unlink()
            image.unlink()

if __name__=='__main__':capture(Path(sys.argv[1]))

def verify(folder):
    import numpy as np
    from PIL import Image
    content=folder/'stock'
    summary={}
    expected={'640x400':(640,400,1),'1440x720':(800,400,1),
              '1920x1080':(711,400,2),'1280x1001':(640,500,2)}
    def pixels(file):
        with Image.open(file) as im:
            check(im.mode=='RGBA' and im.format=='PNG',file)
            return np.array(im)
    for w,h in SCREENS:
        tag=f'{w}x{h}'
        info=read(content/(tag+'.json'))
        vx,vy,scale=expected[tag]
        cw,ch=vx*scale,vy*scale
        check(info['size']==[w,h] and info['viewport']==[vx,vy] and info['texture']==[cw,ch] and
              info['draws']==info['steps']==3 and info['mode']==info['scale']==1 and info['aspect']==4
              and info['method']=='gl_compatibility' and info['driver']!='dummy',info)
        reference=pixels(content/(tag+'.png'))
        check(reference.shape==(ch,cw,4) and (reference!=reference[0,0]).any(),tag)
        x,y=(w-cw+1)//2,(h-ch+1)//2
        for target in ('browser','douyin'):
            image=pixels(folder/target/(tag+'.png'))
            check(image.shape==(h,w,4),tag)
            crop=image[y:y+ch,x:x+cw]
            delta=int(np.count_nonzero((reference!=crop).any(axis=2)))
            check(not delta,(target,tag,'changed pixels',delta))
            margin=(image!=[16,24,32,255]).any(axis=2)
            margin[y:y+ch,x:x+cw]=False
            check(not margin.any(),(target,tag,'outside content'))
        summary[tag]=dict(logical=[vx,vy],content=[x,y,cw,ch],different_pixels=0,
                          reference_rgba=sha(reference.tobytes()))
    controls={}
    for name,left,right in [('north',173,189),('south',183,189),('released',183,189),
                            ('multi',203,169),('single',203,159),('resume',203,159)]:
        data=pixels(folder/'douyin'/(name+'.png'))
        if name in ('north','south','released'):
            check(np.array_equal(data,pixels(folder/'browser'/(name+'.png'))),name)
        for rgb,x,y in [([0,255,255],68,left),([255,0,255],564,right)]:
            ys,xs=np.nonzero((data[:,:,:3]==rgb).all(axis=2))
            check(len(ys)==240 and (xs.min()+xs.max()+1)==2*x and (ys.min()+ys.max()+1)==2*y,(name,x,y))
        controls[name]=dict(left_y=left,right_y=right)
    return dict(surfaces=summary,gestures=controls,
                evidence={f.relative_to(folder).as_posix():sha(f.read_bytes()) for f in sorted(folder.rglob('*')) if f.is_file()},
                host='Chrome Canvas2D with browser events and injected tt lifecycle')
