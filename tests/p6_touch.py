"""Compare physical inputs in stock 4.8 against optional host controls in JS."""
from copy import deepcopy
from pathlib import Path
import argparse
import shutil
import subprocess
import sys
import tempfile

TESTS=Path(__file__).resolve().parent
sys.path.insert(0,str(TESTS.parent/'build'))
import source
from source import HOME, PIN, STOCK, Unsupported, invoke, stage, read, save
from cli import build_payload
from link import link

PROJECT=TESTS/'p6_touch'
PLAN=TESTS/'p6_touch_layout.json'


def require(ok,*info):
    if not ok:raise AssertionError(info)


def reference(out):
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        folder=Path(tmp)
        stage(PROJECT,folder/'src')
        shutil.copyfile(TESTS/'p6_touch_oracle.gd',folder/'src/oracle.gd')
        shutil.copyfile(TESTS/'p6_touch_steps.json',folder/'src/steps.json')
        invoke(STOCK,folder/'src',folder/'editor',['--editor','--import'])
        invoke(STOCK,folder/'src',folder/'run',['--script','res://oracle.gd','--fixed-fps','60','--quit-after','150'])
        rows=read(folder/'src/.godot/touch.json')
        save(out/'native.json',rows)
    require(len(rows)==10 and rows[4]['right_presses']==rows[7]['right_releases']==1,rows)
    require(rows[3]['position']==[201,105] and rows[-1]['key_events']==8 and rows[4]['secondary_held'],rows)
    require(rows[3]['right_action'] and not rows[6]['right_action'] and not rows[-1]['secondary_held'],rows)
    return len(rows)


def compile_variants(out,visual=False):
    source.CACHE=out
    raw,events,issues=source.extract(PROJECT)
    require(not issues,issues)
    pad=read(PLAN)
    v1={'version':1,'zones':[{'action':'move_right','rect':[.5,0,.5,1]}]}
    static=deepcopy(pad)
    static['stick']['mode']='fixed'
    static['buttons'].extend([dict(rect=[.45,.55,.11,.35],mouse_button=1),
                              dict(rect=[.58,.55,.11,.35],mouse_button=3)])
    del static['active_when']
    negative=[
        (('version',),2.0),(('unknown',),True),(('stick','mode'),'auto'),
        (('stick','radius'),0),(('stick','deadzone'),1),(('stick','radius'),float('inf')),
        (('stick','rect'),[-1,0,1,1]),(('stick','rect'),[0,.5,1,.6]),
        (('stick','rect'),[True,0,1,1]),(('stick','keys','left'),68),(('stick','keys','up'),-1),
        (('buttons',0,'rect'),[.05,.5,.2,.1]),(('buttons',0,'mouse_button'),True),
        (('buttons',0,'mouse_button'),4),(('buttons',),pad['buttons']*2),
        (('active_when','on_screen'),['Missing']), (('active_when','hidden'),['../Menu']),
        (('active_when','visible'),['Menu']), (('buttons',0,'active_when'),{'script':'x'}),
        (('stick',),None)
    ]
    for path,value in negative:
        bad=deepcopy(pad)
        obj=bad
        for k in path[:-1]:obj=obj[k]
        obj[path[-1]]=value
        try:link(PROJECT,deepcopy(raw),deepcopy(events),layout=bad)
        except Unsupported as error:
            require(error.issue['code']=='TOUCH_LAYOUT',error.issue)
        else:raise AssertionError(('Invalid touch layout accepted',path))
    try:link(PROJECT,deepcopy(raw),deepcopy(events),disabled=['touch_controls'],layout=pad)
    except Unsupported as error:require(error.issue['code']=='MODULE_DISABLED',error.issue)
    else:raise AssertionError('Disabled touch controls accepted')

    sizes={}
    for name,layout in [('none',None),('legacy',v1),('floating',pad),('fixed',static)]:
        ir,files,issues=link(PROJECT,deepcopy(raw),deepcopy(events),layout=layout)
        require(not issues,issues)
        versions={f['id'] for f in ir['features']}
        require(('touch_controls' in versions)==(name in ('fixed','floating')))
        require(('zones' in versions)==(name=='legacy'))
        if name=='floating' and visual:
            rendering=out/name/'webgl2'
            rendering.mkdir(parents=True)
            build_payload(rendering,'browser',ir,files,'webgl2')
        for target in ('browser','douyin','wechat','taptap','module') if name=='floating' else ('douyin',):
            folder=out/name/target
            folder.mkdir(parents=True)
            build_payload(folder,target,ir,files,'canvas2d')
            report=read(folder/'report/modules.json')
            require(('hosts/touch-controls.mjs' in report)==('touch_controls' in versions),name,target,report)
            require(('hosts/zones.mjs' in report)==(name=='legacy'),name,target)
            if target=='douyin':sizes[name]=(folder/'payload/game.js').stat().st_size
    return dict(rejections=len(negative)+1,payload_bytes=sizes)


def screenshots(out):
    from PIL import Image, ImageChops
    from p6_space_line import node
    stats=node('p6_touch_browser.cjs',out)
    for backend,folder in [('canvas2d','browser'),('webgl2','webgl2')]:
        frames=stats[backend]=[]
        for i,row in enumerate(read(out/'native.json')):
            with Image.open(out/'floating'/folder/f'control-{i}.png') as source_image:
                require(source_image.size==(800,600),backend,i,source_image.size)
                image=source_image.convert('RGB')
            # Locate the entire red square. No interpolation, clipping or edge
            # allowance can hide a one-pixel error in the physical-key result.
            red,green,_=image.split()
            mask=ImageChops.subtract(red,green).point(lambda v:255 if v>180 else 0)
            x,y=row['position']
            require(mask.getbbox()==(2*x,2*y+60,2*x+20,2*y+80),backend,i,mask.getbbox(),row)
            require(mask.histogram()[-1]==400,backend,i)
            # Cyan denotes the pressed mouse-button glyph. It stays down
            # even when the finger leaves the original hit rectangle.
            r,g,b=image.getpixel((698,382))
            require(g>170 and b>170 and (g-r>80)==row['secondary_held'],backend,i,r,g,b)
            # The left pad is floating. Its center returns to the fixed
            # indicator only on release.
            if row['id'] in ('origin','deadzone','stop'):
                u,v=(90,168) if row['id']=='stop' else (75,170)
                require(min(image.getpixel((2*u,2*v+60)))>170,backend,i)
            if row['id']=='east':
                r,g,b=image.getpixel((206,400))
                require(g-r>80 and b>195,backend,i,r,g,b)
            frames.append(row['id'])
    return stats


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    parser.add_argument('--visual',action='store_true',help='Chromium multitouch and framebuffer checks')
    args=parser.parse_args()
    out=args.out.resolve()
    require(not out.is_relative_to(TESTS))
    out.mkdir(parents=True)
    summary=compile_variants(out,args.visual)
    summary['events']=reference(out)
    proc=subprocess.run(['node',TESTS/'p6_touch.mjs',out],capture_output=True,timeout=80,cwd=HOME)
    (out/'host.log').write_bytes(proc.stdout+proc.stderr)
    require(proc.returncode==0,(proc.stdout+proc.stderr).decode('utf8','replace')[-1600:])
    summary.update(read(out/'hosts.json'))
    if args.visual:summary.update(screenshots(out))
    summary.update(status='passed',godot=PIN['editor_version'])
    save(out/'summary.json',summary)
    print('PASS',summary['events'],'native input events,',summary['rejections'],'build rejections,',summary['hosts'])


if __name__=='__main__':main()
