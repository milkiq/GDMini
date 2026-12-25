"""Validate edited WAVs with the original 4.8 importer, mixer and PCM payload."""
import io
import math
import os
from pathlib import Path
import re
import shutil
import struct
import sys
import tempfile
import wave

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import source
from source import invoke,STOCK,save,read
from link import link
from emit import compile_js
from packages import plan_packages


def generate(p):
    (p/'project.godot').write_text('config_version=5\n[application]\nrun/main_scene="res://mix.tscn"\n',encoding='utf8')
    # Nontrivial stereo data, silence on both sides, across QOA frames.
    scene=['[gd_scene format=3]']
    nodes=['[node name="Mix" type="Node"]']
    for name in ('dry','trim','normalize','both','qoa','reduce'):
        rate=24000
        channels=1 if name in ('dry','trim','both') else 2
        pcm=bytearray()
        for i in range(16000):
            for ch in range(channels):
                sample=round(8100*math.cos((i+17)*(ch+1)*.041)) if 1700<=i<14391 else 0
                pcm.extend(struct.pack('<h',sample))
        with wave.open(str(p/(name+'.wav')),'wb') as wav:
            wav.setparams((channels,2,rate,0,'NONE',''))
            wav.writeframes(pcm)
        scene.append(f'[ext_resource type="AudioStream" path="res://{name}.wav" id="{name}"]')
        nodes.extend([f'[node name="{name}" type="AudioStreamPlayer" parent="."]',f'stream=ExtResource("{name}")'])
    (p/'mix.tscn').write_text('\n'.join(scene+nodes)+'\n',encoding='utf8')


def configure(p):
    for path in p.glob('*.wav.import'):
        name=path.name.split('.')[0]
        text=path.read_text('utf8')
        edits={'edit/trim':name in ('trim','both','qoa'),'edit/normalize':name in ('normalize','both','qoa'),
               'force/8_bit':name=='reduce','force/mono':name=='reduce','force/max_rate':name=='reduce',
               'force/max_rate_hz':12000,'compress/mode':2 if name=='qoa' else 0}
        for key,value in edits.items():
            text,found=re.subn('^'+key+'=.*',key+'='+str(value).lower(),text,flags=re.MULTILINE)
            assert found==1,(path,key)
        path.write_text(text,encoding='utf8')


def check_pcm(work,p,assets):
    rows=[]
    for i,(path,data) in enumerate(sorted(assets.items())):
        with wave.open(io.BytesIO(data),'rb') as wav:
            channels,width,rate,frames=wav.getparams()[:4]
            raw=wav.readframes(frames)
        if width==1:raw=bytes(x^128 for x in raw)
        key=f'.godot/export-{i}.pcm'
        (p/key).write_bytes(raw)
        rows.append(dict(path=path,pcm='res://'+key,width=width,rate=rate,channels=channels,frames=frames))
    profile=work/'user'
    shutil.copyfile(HOME/'tests/p6_wav.gd',p/'wave-reference.gd')
    save(p/'.godot/waves.json',rows)
    invoke(STOCK,p,profile,['--script','res://wave-reference.gd','--quit-after','20'])
    results=read(p/'.godot/wave-results.json')
    assert len(results)==len(rows)
    for source_info,(path,ok,mixed,fmt) in zip(rows,results):
        assert path==source_info['path'] and ok and mixed==source_info['frames']+200,(source_info,fmt,ok,mixed)
    print(len(rows),'edited imports. All',sum(r[2] for r in results),'mixer frames exactly equal, formats',sorted({r[3] for r in results}))
    return rows


def compare(work):
    setup=work/'import-settings'
    setup.mkdir()
    generate(setup)
    invoke(STOCK,setup,work/'user',['--editor','--import'])
    configure(setup)
    # Godot caches .import mtimes at second resolution. Build the reference
    # from a cold cache even if the settings were edited within that second.
    p=work/'probe'
    shutil.copytree(setup,p,ignore=shutil.ignore_patterns('.godot'))
    invoke(STOCK,p,work/'user',['--editor','--import'])
    raw,events,issues=source.extract(p)
    assert not issues,issues
    ir,files,issues=link(p,raw,events)
    assert not issues,issues
    items=ir['catalog']
    assert len(items)==6 and all('embedded' not in v for v in items.values())
    assert 'base64' not in compile_js(ir)
    manifest,_,_=plan_packages(ir,files,{'version':1,'packages':[]},'douyin')
    assert all(a['kind']=='audio' for a in manifest['assets'].values())
    assets={path:files[v['asset']] for path,v in items.items() if path!='res://dry.wav'}
    assert files[items['res://dry.wav']['asset']]==(p/'dry.wav').read_bytes()
    rows=check_pcm(work,p,assets)
    indexed={r['path']:r for r in rows}
    assert indexed['res://normalize.wav']['frames']==16000
    assert 12000<indexed['res://trim.wav']['frames']<15000
    assert items['res://qoa.wav']['format']==3
    assert indexed['res://reduce.wav']['channels']==1
    assert indexed['res://reduce.wav']['width']==1
    assert indexed['res://reduce.wav']['rate']==12000


if __name__=='__main__':
    base=Path(os.environ.get('GDMINI_AUDIO_WORK',HOME/'.work/p6-a')).resolve()
    base.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='wav-',dir=base) as folder:
        source.CACHE=Path(folder)
        compare(Path(folder))
