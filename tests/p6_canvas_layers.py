"""A screen texture is cached per canvas. A new CanvasLayer must sample again."""
from p5_shared import TESTS,Path,sys,compile_case,save,link
sys.path.insert(0,str(TESTS.parent/'compat/p6'))
from canvas import visuals,BASE,HOME
import subprocess
from PIL import Image,ImageChops

PROJECT=TESTS/'p6_canvas_layers'
STEPS=[dict(name='visible'),dict(name='hidden',tap=[41,32]),dict(name='restored',tap=[41,32])]

def letterbox(dest):
    # Same viewport and input, different physical host bars. An FBO copy
    # including either bar moves UV/FRAGCOORD even if SCREEN_UV looks right.
    jobs=[]
    for x,y in [(36,0),(0,42)]:
        folder=dest/('wide' if x else 'tall')
        inputs=[dict(s,tap=[s['tap'][0]+x,s['tap'][1]+y]) if 'tap' in s else s for s in STEPS]
        jobs.append(dict(root=str(dest/'webgl2/payload'),dest=str(folder),width=192+2*x,height=112+2*y,steps=inputs))
    save(dest/'letterbox.json',jobs)
    subprocess.run(['node',BASE/'canvas.cjs',dest/'letterbox.json'],cwd=HOME,timeout=90,check=True)
    results={}
    for job in jobs:
        x=(job['width']-192)//2
        y=(job['height']-112)//2
        folder=Path(job['dest'])
        for s in STEPS:
            p=s['name']+'.png'
            with Image.open(dest/'stock'/p) as stock,Image.open(folder/p) as actual:
                assert actual.getpixel((0,0))[:3]==(16,24,32)
                area=actual.crop((x,y,x+192,y+112))
                error=max(i[1] for i in ImageChops.difference(stock.convert('RGB'),area.convert('RGB')).getextrema())
                assert error<=1,(folder,p,error)
                results[folder.name+'-'+s['name']]=error
    save(dest/'letterbox-results.json',results)

def run(out,live):
    dest=Path(out).resolve()
    module,ir,raw,events=compile_case(PROJECT,dest)
    _,files,issues=link(PROJECT,raw,events)
    assert not issues,issues
    assert 'hint_screen_texture' in (PROJECT/'read.gdshader').read_text('utf8')
    if live:
        pixels=visuals(PROJECT,dest,ir,files,STEPS,('webgl2',))
        assert pixels['visible']['native']==pixels['restored']['native']!=pixels['hidden']['native']
        with Image.open(dest/'stock/visible.png') as image:
            assert image.getpixel((68,48))[:3]==(255,0,0)
            assert image.getpixel((158,48))[:3]==(51,102,204)
            assert image.getpixel((120,48))[:3]==(204,102,51)
        save(dest/'pixels.json',pixels)
        letterbox(dest)
    print('canvas layers','3 screen samples' if live else 'linked')

if __name__=='__main__':run(sys.argv[1],'--no-visual' not in sys.argv[2:])
