"""Compare generated Line2D behavior and optional packaged browser images to Godot."""
import argparse
from copy import deepcopy
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
import source
from source import HOME, PIN, STOCK, Unsupported, invoke, stage, read, save, sha
from link import link
from cli import build_payload

TESTS = HOME/'tests'
PROJECT = TESTS/'p6_space_line'
BACKENDS = ('webgl2','canvas2d')


def require(ok,*details):
    if not ok:
        raise AssertionError(details)


def node(script, *args):
    env = dict(os.environ)
    env.setdefault('PW_CORE', str(HOME/'compat/node_modules/playwright-core'))
    proc = subprocess.run(['node',TESTS/script,*args],cwd=HOME,env=env,capture_output=True,timeout=90)
    require(proc.returncode==0,script,proc.stderr.decode('utf8','replace')[-1700:])
    return json.loads(proc.stdout)


def export(folder):
    old = source.CACHE
    try:
        source.CACHE = folder
        raw,events,issues = source.extract(PROJECT)
    finally:
        source.CACHE = old
    require(not issues,issues)
    ir,files,issues = link(PROJECT,raw,events)
    require(not issues,issues)
    features = [f['id'] for f in ir['features']]
    require({'lines','curves','touch','y_sort'}<=set(features),features)
    require('transform_2d' not in features,features)
    for name in ('lines','curves','y_sort'):
        try:
            _,_,issues = link(PROJECT,raw,events,(name,))
        except Unsupported as ex:
            issues = [ex.issue]
        require(any(i['code']=='MODULE_DISABLED' for i in issues),name,issues)
    other = deepcopy(raw)
    other['scenes']['res://lines.tscn']['nodes'][1]['props'].append(['antialiased',True])
    _,_,issues = link(PROJECT,other,events)
    require(any(i['code']=='MISSING_PROPERTY' for i in issues),issues)
    hashes = {}
    for name,target,renderer in [('module','module','canvas2d'),('douyin','douyin','webgl2'),
                                 ('webgl2','browser','webgl2'),('canvas2d','browser','canvas2d')]:
        out = folder/name
        out.mkdir()
        build_payload(out,target,ir,files,renderer)
        hashes[name] = sha((out/'report/generated.mjs').read_bytes())
        mods = read(out/'report/modules.json')
        require('dist/line-mesh.js' in mods and 'dist/line.js' in mods,name)
        require(('dist/line-raster.js' in mods)==(name=='canvas2d'),name,mods)
    require(len(set(hashes.values()))==1,hashes)
    return {'features':features,'generated':hashes}


def native(work,output,visual,project=PROJECT,oracle='p6_space_line_oracle.gd',evidence='lines.json'):
    src,profile=work/'src',work/'profile'
    stage(project,src)
    shutil.copyfile(TESTS/oracle,src/'oracle.gd')
    invoke(STOCK,src,work/'import',['--editor','--import'])
    base=['--script','res://oracle.gd','--fixed-fps','60','--quit-after','100']
    if not visual:
        invoke(STOCK,src,profile,base)
    else:
        profile.mkdir()
        cmd=[STOCK,'--path',src,'--log-file',profile/'render.log',*base,
             '--rendering-method','gl_compatibility','--audio-driver','Dummy','--verbose','--disable-vsync',
             '--position','-12000,-12000','--resolution','256x192','--','visual']
        env=dict(os.environ,APPDATA=str(profile),LOCALAPPDATA=str(profile),GDMINI_TRACE_FILE='')
        proc=subprocess.run(cmd,cwd=src,env=env,capture_output=True,timeout=90,
                            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        text=(proc.stdout+proc.stderr).decode('utf8','replace')
        (output/'render.log').write_text(text,encoding='utf8')
        errors=[s.strip() for s in text.splitlines() if 'ERROR:' in s or 'Parse Error' in s]
        if 'platform/windows/os_windows.cpp:' in text and 'Loaded builtin CA certificates' in text:
            errors=[s for s in errors if s!='ERROR: Failed to read the root certificate store.']
        require(proc.returncode==0 and 'Godot Engine v'+PIN['editor_version'] in text and not errors,errors,text[-500:])
        (output/'native').mkdir()
        for i in range(5):
            name=f'event-{i}.png'
            shutil.copyfile(src/'.godot'/name,output/'native'/name)
    shutil.copyfile(src/'.godot'/evidence,output/'native.json')


def diff(native,actual):
    from PIL import Image, ImageChops
    with Image.open(native) as ref, Image.open(actual) as result:
        require(ref.size==result.size==(256,192))
        delta=ImageChops.difference(ref.convert('RGB'),result.convert('RGB'))
        pixels=delta.get_flattened_data() if hasattr(delta,'get_flattened_data') else list(delta.getdata())
        peaks=[max(s) for s in pixels]
        return dict(above2=sum(d>2 for d in peaks),max=max(peaks),mean=sum(peaks)/len(peaks),
                    native=sha(native.read_bytes()),actual=sha(actual.read_bytes()))


def y_order(folder):
    from PIL import Image
    # Distinct overlays prove stable tie order, local Y despite a mirrored
    # sort root, nested flattening, grouped children, and final Z precedence.
    palette = {(255,0,255):'M',(255,0,0):'R',(0,255,0):'G',(0,0,255):'B',(0,255,255):'C',(255,255,255):'W'}
    samples = []
    for i in range(5):
        with Image.open(folder/f'event-{i}.png') as file:
            picture = file.convert('RGB')
            samples.append(''.join(palette[picture.getpixel((x,152))] for x in [24,31,35,48,57,62]))
    require(samples==['MRRBRW','MGCCCW','MRRRRW','MRCCCW','MRRBRW'],samples)
    return samples


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    parser.add_argument('--visual',action='store_true')
    args=parser.parse_args()
    out=args.output.resolve()
    require(not out.is_relative_to(PROJECT))
    out.mkdir(parents=True)
    report={'godot':PIN['editor_version'],'export':export(out)}
    with tempfile.TemporaryDirectory(dir=out,prefix='lines-') as t:
        native(Path(t),out,args.visual)
    replay=node('p6_space_line_replay.mjs',out/'module/payload/game.mjs')
    save(out/'js.json',replay['rows'])
    reference=read(out/'native.json')
    require(len(reference)==len(replay['rows'])==5)
    for a,b in zip(reference,replay['rows']):
        require(a==b,a,b)
    report.update(nodes=16,events=5,triangles=replay['triangles'])
    if args.visual:
        report.update(node('p6_space_line_browser.cjs',out))
        report['yOrder']=y_order(out/'native')
        for name in BACKENDS:
            report[name]=[diff(out/'native'/f'event-{i}.png',out/name/f'event-{i}.png') for i in range(5)]
            print(name,[(d['above2'],d['max'],round(d['mean'],4)) for d in report[name]])
        save(out/'summary.json',report)
        for name in BACKENDS:
            for i,row in enumerate(report[name]):
                # Both renderers must agree to within two 8-bit values at
                # every RGB channel, including all half-pixel coverage ties.
                require(row['above2']==0 and row['max']<=2,name,i,row)
    report.update(status='passed')
    save(out/'summary.json',report)
    print('PASS',report['nodes'],'line nodes,',report['events'],'behavior slices')


if __name__=='__main__':
    main()
