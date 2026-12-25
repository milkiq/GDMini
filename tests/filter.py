"""Differential tests for region clipping under WebGL2 and Canvas2D."""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image,ImageChops

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
from source import STOCK,PIN,invoke,stage,toolcheck,read,save
from cli import project_build

FIXTURE=HOME/'tests/fixtures/filter'
EVENTS=('linear','reduced','subpixel','nearest')
BACKENDS=('canvas2d','webgl2')


def require(ok,message):
    if not ok:
        raise AssertionError(message)


def capture(tmp,out):
    toolcheck()
    project=tmp/'reference'
    stage(FIXTURE,project)
    invoke(STOCK,project,tmp/'import',['--editor','--import'])
    shutil.copyfile(HOME/'tests/filter_oracle.gd',project/'oracle.gd')
    profile=tmp/'profile'
    profile.mkdir()
    command=[STOCK,'--path',project,'--script','res://oracle.gd','--log-file',tmp/'stock.log',
             '--rendering-method','gl_compatibility','--audio-driver','Dummy',
             '--position','-12000,-12000','--resolution','112x140','--fixed-fps','60',
             '--disable-vsync','--quit-after','80']
    proc=subprocess.run(command,cwd=project,capture_output=True,timeout=70,
                        env=dict(os.environ,APPDATA=str(profile),LOCALAPPDATA=str(profile)),
                        creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    log=(proc.stdout+proc.stderr).decode('utf8','replace')
    require(not proc.returncode and 'ERROR:' not in log and PIN['editor_version'] in log,log[-1400:])
    out.mkdir()
    for event in EVENTS:
        shutil.copyfile(project/'.godot'/(event+'.png'),out/(event+'.png'))


def compare(out):
    results={}
    for event in EVENTS:
        for kind in ('stock',*BACKENDS):
            with Image.open(out/kind/(event+'.png')) as frame:
                image=frame.convert('RGB')
            require(image.size==(112,140),kind+' viewport')
            red=image.getchannel('R')
            cuts=[]
            for y in (4,26):
                for x in (4,30,56,82):
                    cuts.append(red.crop((x,y,x+18,y+17)).getextrema()[1])
            for y in (48,70,92,114):
                cuts.append(red.crop((4,y,90,y+17)).getextrema()[1])
            record={'neighborRed':cuts}
            if kind=='stock':
                native=image
            else:
                diff=ImageChops.difference(native,image)
                delta=[max(c) for c in (diff.get_flattened_data() if hasattr(diff,'get_flattened_data') else diff.getdata())]
                record.update(maxDelta=max(delta),changed=sum(d>0 for d in delta),
                              overOne=sum(d>1 for d in delta),overEight=sum(d>8 for d in delta))
            results[kind+'/'+event]=record
    return results


def run(tmp,out):
    capture(tmp,out/'stock')
    result=project_build(FIXTURE,tmp/'module','module')
    require(result['status']=='built',result['issues'])
    require(sum(k.endswith('.png') for k in result['files'])==1,'expected shared atlas')
    subprocess.run(['node',HOME/'tests/filter.mjs',tmp/'module/payload',out],check=True,timeout=60)
    metrics=compare(out)
    host=read(out/'host.json')
    save(out/'result.json',dict(stock=PIN['editor_version'],archive=result['archive'],
                                 metrics=metrics,host=host))
    for backend in BACKENDS:
        require(host[backend]['images']==1,backend+' did not share the atlas')
        for event in EVENTS:
            data=host[backend]['frames'][event]
            require(data['commands']==28 and data['clipped']==19,backend+' filter flags')
            label=backend+'/'+event
            result=metrics[label]
            require(result['maxDelta']<=1,label+' exceeded one RGB level')
    for key,record in metrics.items():
        red=record['neighborRed']
        for i in (0,2,4,6,8,10,11):
            require(red[i]==0,f'{key} protected region {i} sampled a neighbor')
        for i in (1,3,5,7,9):
            require((red[i]==0 if key.endswith('nearest') else red[i]>=50),
                    f'{key} failed the unclipped control in region {i}')
    print('PASS filter',len(EVENTS),'event groups x 2 backends, 0 protected neighbor red, <=1 RGB level')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    args=parser.parse_args()
    args.output.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory(dir=args.output,prefix='check-') as wd:
        run(Path(wd).resolve(),args.output.resolve())
