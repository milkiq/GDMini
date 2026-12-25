"""Match a deterministic stock scene after logical emission and lifetime events."""
import argparse
from copy import deepcopy
import json
import math
import os
from pathlib import Path
import struct
import subprocess
import sys
import zlib
from PIL import Image

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import source
from source import stage, invoke, STOCK, Unsupported, PIN
from link import link
from cli import build_payload

FIXTURE=HOME/'tests/p6_particles'
EVENTS=('born','grow','turn','wrap','expire')
COLORS=[(223,65,35),(38,166,226),(248,209,38),(41,192,71)]
FRAMES={'born':[0]*4,'grow':[1]*4,'turn':[2]*4,'wrap':[0,3,0,3]}


def atlas(path):
    def chunk(t,data):
        return struct.pack('!I',len(data))+t+data+struct.pack('!I',zlib.crc32(t+data))
    # Solid cells isolate coverage and UV frame choice from linear filtering.
    data=b''.join(b'\0'+b''.join(bytes([*COLORS[2*(y//6)+x//8],255]) for x in range(16)) for y in range(12))
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!IIBBBBB',16,12,8,6,0,0,0))+
                     chunk(b'IDAT',zlib.compress(data))+chunk(b'IEND',b''))


def reference(project,work):
    profile=work/'user'
    invoke(STOCK,project,profile,['--editor','--import'])
    args=[STOCK,'--path',project,'--script','res://reference.gd','--log-file',work/'reference.log',
          '--rendering-method','gl_compatibility','--audio-driver','Dummy','--position','-12000,-12000',
          '--resolution','160x112','--fixed-fps','64','--disable-vsync','--quit-after','70']
    proc=subprocess.run(args,cwd=project,capture_output=True,timeout=70,
        env=dict(os.environ,APPDATA=str(profile),LOCALAPPDATA=str(profile)),
        creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    log=(proc.stdout+proc.stderr).decode('utf8','replace')
    assert not proc.returncode and 'ERROR:' not in log and PIN['editor_version'] in log,log[-1800:]


def compare_image(name,sink,commands,native,rendered):
    """Use geometric coverage only on edge pixels, never as a global RGB tolerance."""
    if name=='expire':
        assert not commands and not any(native) and not any(rendered)
        return 0,0,0
    assert len(commands)==16
    # Pixel centers within half a pixel can be antialiased by Canvas. The
    # software WebGL rasterizer rounds vertices to 1/16 pixel precision.
    half_step=1/32
    edge_limit=half_step+(.5 if sink=='canvas2d' else 0)
    edge_count=0
    max_edge=max_drift=0
    for quadrant,expected_frame in enumerate(FRAMES[name]):
        cells=commands[quadrant*5:quadrant*5+5]
        shapes=[]
        for (a,b,c,d,x,y),source_rect in cells:
            assert source_rect==[(expected_frame%2)*8,(expected_frame//2)*6,8,6],(name,source_rect)
            scale=math.hypot(a,b)
            assert scale>0 and abs(a-d)<1e-6 and abs(b+c)<1e-6
            shapes.append((a/scale,b/scale,x,y,4*scale,3*scale))
        def distance(x,y):
            # Signed distance of this pixel center to the union of all quads.
            return min(max(abs(u*(x-ox)+v*(y-oy))-w,
                           abs(u*(y-oy)-v*(x-ox))-h) for u,v,ox,oy,w,h in shapes)
        hue=COLORS[expected_frame]
        metrics=[[0.,0.,0.],[0.,0.,0.]]
        left,top=(quadrant%2)*80,(quadrant//2)*56
        for y in range(top,top+56):
            for x in range(left,left+80):
                i=(y*160+x)*3
                a,b=native[i:i+3],rendered[i:i+3]
                for value,metric in zip((a,b),metrics):
                    amount=max(value)/max(hue)
                    # Even partially covered pixels may contain only the selected
                    # cell's color, with rounding for overlapping alpha layers.
                    assert max(abs(channel-amount*h) for channel,h in zip(value,hue))<=1.5,(name,sink,'hue',x,y)
                    metric[0]+=amount;metric[1]+=amount*x;metric[2]+=amount*y
                signed=distance(x+.5,y+.5)
                if abs(signed)>half_step:
                    assert bool(max(a))==(signed<0),(name,'wrong geometry',x,y,signed)
                if all(abs(v-w)<=1 for v,w in zip(a,b)):continue
                edge=abs(signed)
                assert edge<=edge_limit,(name,sink,x,y,'interior pixel',edge)
                max_edge=max(max_edge,edge)
                edge_count+=1
        assert all(t[0]>0 for t in metrics)
        ca,cb=[(x/w,y/w) for w,x,y in metrics]
        drift=math.dist(ca,cb)
        assert drift<1,(name,sink,'centroid',quadrant,drift)
        max_drift=max(max_drift,drift)
    return edge_count,max_edge,max_drift


def check_events(work):
    project=work/'source'
    stage(FIXTURE,project)
    atlas(project/'frames.png')
    reference(project,work)
    raw,events,issues=source.extract(project)
    assert not issues,issues
    ir,files,issues=link(project,raw,events)
    assert not issues,issues
    assert {'particles','particle_motion','materials'}<={f['id'] for f in ir['features']}
    build_payload(work,'module',ir,files)
    for name,expected in [('pruned','MODULE_DISABLED'),('shape','PARTICLE_VALUE'),('curve','PARTICLE_CURVE'),
                          ('grid','PARTICLE_FRAMES'),('lighting','MATERIAL_MODE')]:
        bad=deepcopy(raw)
        props=bad['scenes']['res://view.tscn']['nodes'][1]['props']
        if name=='shape':props.append(['emission_shape',6])
        if name=='curve':props.append(['scale_amount_curve',{'k':'Curve','path':'res://frames.png'}])
        if name=='grid':bad['catalog']['res://view.tscn::Sheet']['sheet'][0]=0
        if name=='lighting':bad['catalog']['res://view.tscn::Sheet']['light_mode']=2
        try:errors=link(project,bad,events,['particle_motion'] if name=='pruned' else ())[2]
        except Unsupported as e:errors=[e.issue]
        assert any(e['code']==expected for e in errors),(name,expected,errors)
    subprocess.run(['node',HOME/'tests/p6_particles.mjs',work],cwd=HOME,check=True,timeout=65)
    def pixels(path):
        with Image.open(path) as img:
            assert img.size==(160,112)
            return img.convert('RGB').tobytes()
    for name in EVENTS:
        reference_pixels=pixels(project/'.godot'/(name+'.png'))
        assert any(reference_pixels)==(name!='expire'),name
        commands=json.loads((work/('data-'+name+'.json')).read_text('utf8'))
        for sink in ('canvas2d','webgl2'):
            rendered=pixels(work/(sink+'-'+name+'.png'))
            count,edge,drift=compare_image(name,sink,commands,reference_pixels,rendered)
            print(name,sink,'edge pixels',count,'max edge distance',round(edge,5),'max centroid',round(drift,4))
            if name=='turn':
                for mode in ('neighboring-frame','one-pixel-shift'):
                    bad=(pixels(work/(sink+'-grow.png')) if mode=='neighboring-frame' else bytes(3)+rendered[:-3])
                    try:compare_image(name,sink,commands,reference_pixels,bad)
                    except AssertionError:pass
                    else:raise AssertionError('missed '+mode+' on '+sink)
    print('P6 particle event images passed. Five negative checks passed.')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('out',type=Path)
    output=parser.parse_args().out.resolve()
    output.mkdir(parents=True)
    source.CACHE=output
    check_events(output)
