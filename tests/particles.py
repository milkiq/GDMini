"""CPUParticles2D event snapshots against stock Godot, Canvas2D and WebGL2."""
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
from source import STOCK,PIN,invoke,stage,toolcheck,read,save,Unsupported
from cli import project_build
from registry import Registry
from particles import validate_node

FIXTURE=HOME/'tests/fixtures/particles'
EVENTS=('idle','start','flight','move','lifetime','cycle','drain','repeat','new_seed','stopped',
        'loop','natural','half','warmup','stagger')
BACKENDS=('canvas2d','webgl2')


def require(ok,message):
    if not ok:
        raise AssertionError(message)


def capture(tmp,out):
    toolcheck()
    project=tmp/'reference'
    stage(FIXTURE,project)
    invoke(STOCK,project,tmp/'import',['--editor','--import'])
    profile=tmp/'profile'
    profile.mkdir()
    for name in ('oracle','phase'):
        shutil.copyfile(HOME/f'tests/particles_{name}.gd',project/(name+'.gd'))
        command=[STOCK,'--path',project,'--script',f'res://{name}.gd','--log-file',tmp/(name+'.log'),
             '--rendering-method','gl_compatibility','--audio-driver','Dummy',
             '--position','-12000,-12000','--resolution','160x112','--fixed-fps','64',
             '--disable-vsync','--quit-after','100']
        proc=subprocess.run(command,cwd=project,capture_output=True,timeout=70,
                        env=dict(os.environ,APPDATA=str(profile),LOCALAPPDATA=str(profile)),
                        creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        log=(proc.stdout+proc.stderr).decode('utf8','replace')
        require(not proc.returncode and 'ERROR:' not in log and PIN['editor_version'] in log,log[-1400:])
    out.mkdir()
    for name in ['observations.json','phase.json',*(event+'.png' for event in EVENTS)]:
        shutil.copyfile(project/'.godot'/name,out/name)


def controls():
    reg=Registry()
    rejected=[]
    def check_rejection(label,code,fn):
        try:
            fn()
        except Unsupported as error:
            require(error.issue['code']==code,error.issue)
            rejected.append(label)
        else:
            raise AssertionError('accepted '+label)
    reg.use('GPUParticles2D','test')
    check_rejection('GPU trails','MISSING_PROPERTY',lambda:reg.prop('GPUParticles2D','trail_enabled','test',True))
    point_only=Registry(('particle_motion',))
    for key in ('emission_shape','scale_amount_curve','orbit_velocity_min','anim_speed_max',
                'color_ramp','damping_max','particle_flag_align_y'):
        reg.prop('CPUParticles2D',key,'test',True)
        check_rejection(key,'MODULE_DISABLED',lambda:point_only.prop('CPUParticles2D',key,'test',True))
    for key,value in (('amount',0),('lifetime',0),('randomness',2),('fixed_fps',-1),
                      ('draw_order',7),('texture',{'k':'AtlasTexture','path':'res://atlas.tres'})):
        check_rejection(key,'PARTICLE_TEXTURE' if key=='texture' else 'PARTICLE_VALUE',
                        lambda:validate_node(dict(source='test',props=[[key,value]]),{'textures':{}}))
    return rejected


def compare(out):
    observations=read(out/'stock/observations.json')
    js=read(out/'exported.json')
    require(js['events']==observations,'script events differ from stock, see exported.json')
    require(set(observations)==set(EVENTS) and observations['natural'][-1]==[3,2],
            'incomplete natural finish probe')
    for kind in ('stock',*BACKENDS):
        def pixels(label):
            with Image.open(out/kind/(label+'.png')) as source:
                return source.convert('RGB').tobytes()
        require(pixels('start')==pixels('repeat'),kind+' did not reproduce its seed')
        require(pixels('start')!=pixels('new_seed'),kind+' ignored a seed change')
        require(pixels('idle')==pixels('drain')==pixels('natural'),kind+' retained a finished instance')
        require(pixels('flight')!=pixels('move'),kind+' missed parent motion')
    metrics={}
    for event in EVENTS:
        with Image.open(out/'stock'/(event+'.png')) as native:
            reference=native.convert('RGB')
        for backend in BACKENDS:
            with Image.open(out/backend/(event+'.png')) as actual:
                require(actual.size==reference.size==(160,112),backend+' dimensions')
                diff=ImageChops.difference(reference,actual.convert('RGB'))
            maximum=max(b for _,b in diff.getextrema())
            if maximum>1:
                diff.save(out/backend/(event+'-diff.png'))
                raise AssertionError(f'{backend} / {event} differs by {maximum} at {diff.getbbox()}')
            metrics[backend+'/'+event]=maximum
    chart=read(out/'stock/phase.json')
    phase=js.pop('phase')
    require(phase['canvas2d']==phase['webgl2'],'backends disagree at texel boundaries')
    diagnostics=[]
    for native,sprite,host in zip(chart['particles'],chart['sprite'],phase['webgl2'],strict=True):
        require(native[0]==sprite[0]==host[0] and len(host[1])==10,'inconsistent phase data')
        if native[0] in (.25,.75):
            require(native==sprite==host,'noncritical phase disagrees')
        diagnostics.append(dict(phase=native[0],
            differingSamples=sum(a!=b for a,b in zip(native[1],host[1],strict=True)),
            nativeParticleVsSprite=sum(a!=b for a,b in zip(native[1],sprite[1],strict=True))))
    return dict(**js,maxChannelDifference=metrics,phaseDiagnostics=diagnostics)


def run(tmp,out):
    capture(tmp,out/'stock')
    result=project_build(FIXTURE,tmp/'module','module')
    require(result['status']=='built',result['issues'])
    require('particles' in result['features'] and len(result['bindings'])>=3,result['bindings'])
    subprocess.run(['node',HOME/'tests/particles.mjs',tmp/'module/payload',out],check=True,timeout=65)
    report=compare(out)
    report.update(stock=PIN['editor_version'],archive=result['archive'],
                  bindings=result['bindings'],controls=controls())
    save(out/'result.json',report)
    print('PASS particles',len(EVENTS),'event groups x 2 renderers, <=1 RGB level,',
          len(report['controls']),'negative controls')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    args=parser.parse_args()
    args.output.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory(dir=args.output,prefix='check-') as wd:
        run(Path(wd).resolve(),args.output.resolve())
