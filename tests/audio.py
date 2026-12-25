"""Check stock AudioStreamPlayer behavior, external assets and both hosts."""
import argparse
from copy import deepcopy
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
from source import STOCK, PIN, Unsupported, stage, invoke, toolcheck, read, save, sha
from cli import project_build,build_payload
from audio import prepare, validate, validate_node

FIXTURE=HOME/'tests/fixtures/audio'


def require(condition,message):
    if not condition:
        raise AssertionError(message)


def capture(tmp,output):
    toolcheck()
    project=tmp/'project'
    stage(FIXTURE,project)
    invoke(STOCK,project,tmp/'import',['--editor','--import'])
    shutil.copyfile(HOME/'tests/audio_oracle.gd',project/'oracle.gd')
    invoke(STOCK,project,tmp/'native',['--script','res://oracle.gd','--audio-driver','Dummy',
                                      '--max-fps','120','--quit-after','400'])
    state=read(project/'.godot/audio.json')
    require(state['completed'][2]==1,'expected exactly one natural completion')
    save(output/'native.json',state)
    return state


def negative_controls(tmp,raw):
    rejected=[]
    name='res://tone.wav'
    bad=tmp/'broken'
    bad.mkdir()
    (bad/'tone.wav').write_bytes(b'not a wave file')
    source=raw['catalog'][name]
    for code,command in (
        ('AUDIO_PATH',lambda:prepare(tmp,deepcopy(raw),None)),
        ('AUDIO_FORMAT',lambda:prepare(bad,deepcopy(raw),None)),
        ('AUDIO_IMPORT',lambda:prepare(FIXTURE,{'catalog':{name:dict(source,rate=1)}},None)),
        ('AUDIO_LOOP',lambda:validate(name,dict(source,loop=2),raw,None)),
        ('AUDIO_LOOP',lambda:validate(name,dict(source,loop=1,begin=20),raw,None)),
        ('AUDIO_BUS',lambda:validate_node(dict(source='node',props=[['bus','Effects']]),raw)),
        ('AUDIO_VALUE',lambda:validate_node(dict(source='node',props=[['pitch_scale',0]]),raw)),
        ('AUDIO_STREAM',lambda:validate_node(dict(source='node',props=[['stream',{'k':'Texture2D'}]]),raw)),
    ):
        try:
            command()
        except Unsupported as error:
            require(error.issue['code']==code,error.issue)
            rejected.append(code)
        else:
            raise AssertionError(code+' accepted')
    return rejected


def run(tmp,output,runtime_only):
    state=capture(tmp,output)
    result=project_build(FIXTURE,tmp/'module','module')
    require(result['status']=='built',result['issues'])
    require('audio' in result['features'] and 'audio2d' in result['features'],result['features'])
    wave=(FIXTURE/'tone.wav').read_bytes()
    asset='assets/'+sha(wave)+'.wav'
    members={'module':result['files']}
    ir=read(tmp/'module/report/linked.json')
    for target in ('browser','douyin'):
        work=tmp/target
        work.mkdir()
        members[target]=build_payload(work,target,ir,{asset:wave})
        modules=read(work/'report/modules.json')
        require('hosts/audio-'+target+'.mjs' in modules and 'hosts/audio-web.mjs' in modules,
                'missing host audio adapter '+target)
    for target,files in members.items():
        require([name for name in files if name.endswith('.wav')]==[asset],files)
        require((tmp/target/'payload'/asset).read_bytes()==wave,'modified audio in '+target)
    subprocess.run(['node',HOME/'tests/audio.mjs',tmp,output],check=True,timeout=50)
    runtime=read(output/'runtime.json')
    require(runtime['events']==state,'audio state mismatch')
    browser=None
    if not runtime_only:
        subprocess.run(['node',HOME/'tests/audio-browser.mjs',tmp,output],check=True,timeout=70)
        browser=read(output/'browser.json')
    blocked=negative_controls(tmp,ir)
    save(output/'result.json',dict(stock=PIN['editor_version'],files=members,events=list(state),
        douyinMock=runtime['douyin'],browser=browser,bindings=result['bindings'],
        buildControls=blocked,runtimeControls=runtime['controls']))
    print('PASS audio',len(state),'event groups,',len(blocked)+runtime['controls'],'negative controls')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    parser.add_argument('--runtime-only',action='store_true',help='skip Chrome audio decoding')
    args=parser.parse_args()
    args.output.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory(dir=args.output,prefix='checks-') as wd:
        run(Path(wd).resolve(),args.output.resolve(),args.runtime_only)
