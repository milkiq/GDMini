"""Run the orthogonal tile export against official rendering and occupancy."""
import argparse
import copy
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HOME = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HOME/'build'))
from source import STOCK, PIN, Unsupported, invoke, stage, toolcheck, read, save
from cli import project_build
from tiles import validate, validate_node

FIXTURE = HOME/'tests/fixtures/tiles'
EVENTS = ('original', 'painted', 'hidden', 'shifted', 'reset')


def require(cond, message):
    if not cond:
        raise AssertionError(message)


def capture(tmp, out):
    toolcheck()
    source, profile = tmp/'stock', tmp/'profile'
    stage(FIXTURE, source)
    invoke(STOCK, source, tmp/'import', ['--editor', '--import'])
    shutil.copyfile(HOME/'tests/tiles_oracle.gd', source/'oracle.gd')
    profile.mkdir()
    command=[STOCK, '--path', source, '--script', 'res://oracle.gd', '--log-file', tmp/'stock.log',
             '--rendering-method', 'gl_compatibility', '--audio-driver', 'Dummy',
             '--position', '-12000,-12000', '--resolution', '128x96', '--fixed-fps', '60',
             '--disable-vsync', '--quit-after', '80']
    proc=subprocess.run(command, cwd=source, capture_output=True, timeout=70,
                        env=dict(os.environ, APPDATA=str(profile), LOCALAPPDATA=str(profile)),
                        creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    log = (proc.stdout+proc.stderr).decode('utf8','replace')
    oracle = source/'.godot/observations.json'
    require(not proc.returncode and 'ERROR:' not in log and PIN['editor_version'] in log and oracle.exists(),log[-1900:])
    observations = read(oracle)
    require(len(observations['original']['physics']) == 8, 'native static occupancy probe did not cover all eight transforms')
    out.mkdir(parents=True)
    shutil.copyfile(oracle,out/'observations.json')
    for event in EVENTS:
        shutil.copyfile(source/'.godot'/(event+'.png'),out/(event+'.png'))
    return observations


def controls(tmp,raw):
    source=tmp/'stock'
    shutil.copyfile(HOME/'tests/tiles_rejections.gd',source/'negative.gd')
    shutil.copyfile(HOME/'build/codecs/tiles.gd',source/'tile_codec.gd')
    invoke(STOCK,source,tmp/'controls',['--script','res://negative.gd','--quit-after','5'])
    rejected=read(source/'.godot/rejections.json')
    require(rejected==['orthogonal','random-start animated tile','tile physics material','degenerate tile contour','malformed'],rejected)

    class Registry:
        def feature(self,name,where):
            require(name=='tint',where)

    path='res://tiles.tres'
    node=dict(raw['scenes']['res://main.tscn']['nodes'][0],source='negative')
    for expected in ('TILE_REGION','TILE_SOURCE','TILE_ALTERNATIVE','TILE_CELL'):
        spec=copy.deepcopy(raw['catalog'][path])
        atlas=spec['sources'][0]
        if expected=='TILE_REGION':
            atlas['margins']=[65535,0]
        elif expected=='TILE_SOURCE':
            atlas['id']=32768
        elif expected=='TILE_ALTERNATIVE':
            atlas['tiles'][0]['alternatives'][0]['id']=4096
        else:
            dict(node['props'])['tile_map_data']['v']['runs'][3]=999
        try:
            validate(path,spec,raw,Registry())
            validate_node(node,raw)
        except Unsupported as exc:
            require(exc.issue['code']==expected,exc.issue)
            rejected.append(expected)
        else:
            raise AssertionError(f'{expected} was accepted')
    return rejected


def compare(out,reference):
    from PIL import Image, ImageChops
    exported=read(out/'exported.json')
    observations=exported.pop('observations')
    require(observations.keys()==reference.keys(),'missing tile observations')
    for key,native in reference.items():
        actual=observations[key]
        if isinstance(native,dict):
            for field in native:
                require(native[field]==actual.get(field),f'{key} / {field} differs, see exported.json')
        else:
            require(actual==native,key+' differs, see exported.json')
    pixels={}
    for backend in ('canvas2d','webgl2'):
        for event in EVENTS:
            name=event+'.png'
            with Image.open(out/'stock'/name) as native, Image.open(out/backend/name) as actual:
                require(native.size==actual.size== (128,96),name+' size')
                delta=ImageChops.difference(native.convert('RGB'),actual.convert('RGB'))
            if delta.getbbox():
                delta.save(out/backend/(event+'-diff.png'))
                raise AssertionError(f'{backend} / {event}: pixel mismatch at {delta.getbbox()}')
            pixels[backend+'/'+event]=0
    return dict(**exported,changedPixels=pixels,gridCases=len(reference['coordinates']))


def run(tmp, out, oracle_only=False):
    reference = capture(tmp,out/'stock')
    if oracle_only:
        print('CAPTURED', out)
        return
    result=project_build(FIXTURE, tmp/'module', 'module')
    require(result['status']=='built',result.get('issues',[]))
    require('tiles' in result['features'] and 'tint' in result['features'],result['features'])
    require(sum(k.endswith('.png') for k in result['files'])==1,'atlas duplication')
    blocked=controls(tmp,read(tmp/'module/report/scene.json'))
    subprocess.run(['node',HOME/'tests/tiles.mjs',tmp/'module/payload',out],check=True,timeout=80)
    report=compare(out,reference)
    report.update(stock=PIN['editor_version'],archive=result['archive'],
                  buildControls=blocked,bindings=result['bindings'])
    save(out/'result.json',report)
    print('PASS tiles',len(EVENTS),'events x 2 renderers, 0 pixel differences,',
          report['gridCases'],'coordinate cases,',len(blocked)+report['blocked'],'rejections')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    parser.add_argument('--oracle-only',action='store_true')
    args=parser.parse_args()
    args.output.mkdir(exist_ok=False,parents=True)
    with tempfile.TemporaryDirectory(dir=args.output,prefix='checks-') as wd:
        run(Path(wd).resolve(), args.output.resolve(), args.oracle_only)
