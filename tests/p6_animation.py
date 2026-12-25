"""Generate a fresh animation library in Godot and replay its exported typed tracks."""
import copy
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import source
from source import stage, invoke, STOCK, Unsupported
from link import link
from emit import compile_js

FIXTURE=HOME/'tests/p6_animation'


def stamp(path,color):
    def chunk(typ,data):
        return struct.pack('!I',len(data))+typ+data+struct.pack('!I',zlib.crc32(typ+data))
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!IIBBBBB',4,4,8,6,0,0,0))+
                     chunk(b'IDAT',zlib.compress((b'\0'+bytes(color)*4)*4))+chunk(b'IEND',b''))


def compare(work):
    project=work/'motion-project'
    stage(FIXTURE,project)
    (project/'stage.tscn').write_text('[gd_scene format=3]\n[node name="Stage" type="Node2D"]\n')
    stamp(project/'a.png',[255,0,0,255])
    stamp(project/'b.png',[0,255,0,255])
    shutil.copyfile(HOME/'tests/p6_audio/cue.mp3',project/'cue.mp3')
    invoke(STOCK,project,work/'user',['--editor','--import'])
    invoke(STOCK,project,work/'user',['--script','res://reference.gd','--quit-after','600'])
    raw,events,issues=source.extract(project)
    assert not issues,issues
    ir,files,issues=link(project,raw,events)
    assert not issues,issues
    assert {'timeline','timeline_events','node_groups','compressed_audio'}<={f['id'] for f in ir['features']}
    assert len(files)==3
    clip=next(path for path,a in raw['catalog'].items() if a['kind']=='Animation')
    assert raw['catalog'][clip]['dependencies']==['res://a.png','res://b.png','res://cue.mp3']
    (work/'generated.mjs').write_text(compile_js(ir),encoding='utf8')
    subprocess.run(['node',HOME/'tests/p6_animation.mjs',work],cwd=HOME,check=True)
    for name,expected in [('disabled','MODULE_DISABLED'),('method','ANIMATION_METHOD'),('bad_key','ANIMATION_KEYS'),
                          ('private','SYMBOL'),('type','ANIMATION_TYPE'),('audio','ANIMATION_AUDIO'),
                          ('deps','ANIMATION_RESOURCE'),('receiver','ANIMATION_TARGET')]:
        bad=copy.deepcopy(raw)
        spec=bad['catalog'][clip]
        curve,texture,method,audio=spec['tracks']
        if name=='method':method['args'][0]=[]
        if name=='private':method['values'][0]='__proto__'
        if name=='bad_key':curve['handles'][0][2]=-2
        if name=='type':texture['kinds'][0]='Color'
        if name=='audio':audio['offsets'][0]=[10,20]
        if name=='deps':spec['dependencies'].pop()
        if name=='receiver':audio['path']='Card'
        try:errors=link(project,bad,events,('timeline_events',) if name=='disabled' else ())[2]
        except Unsupported as ex:errors=[ex.issue]
        assert any(e['code']==expected for e in errors),(name,expected,errors)
    print('8 negative animation contracts passed.')


if __name__=='__main__':
    root=Path(os.environ.get('GDMINI_MOTION_WORK',HOME/'.work/p6-a')).resolve()
    root.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='animation-',dir=root) as temp:
        source.CACHE=Path(temp)
        compare(Path(temp))
