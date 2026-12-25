"""Compile a fresh stock Godot audio project and compare event slices with JS."""
from pathlib import Path
import copy
import io
import json
import os
import subprocess
import sys
import tempfile
import wave

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import source
from source import stage, invoke, STOCK, read, save, Unsupported
from link import link
from emit import compile_js
from packages import plan_packages
from audio import _shape, prepare

FIXTURE=HOME/'tests/p6_audio'


def check_invalid(action,code):
    try:
        action()
    except Unsupported as exc:
        assert exc.issue['code']==code, exc
    else:
        raise AssertionError('missing '+code)


def compare(work):
    project=work/'reference'
    stage(FIXTURE,project)
    with wave.open(str(project/'tone.wav'),'wb') as wav:
        wav.setparams((1,2,24000,0,'NONE','not compressed'))
        wav.writeframes(b'\x20\x15\xe0\xf2'*6000)
    invoke(STOCK,project,work/'user',['--editor','--import','--verbose'])
    invoke(STOCK,project,work/'user',['--script','res://reference.gd','--quit-after','4'])
    result=read(project/'native.json')
    assert [result[k] for k in ('start','requested','mixed','advance')]==[0,0,1,0],result
    raw,events,issues=source.extract(FIXTURE)
    assert not issues,issues
    ir,files,issues=link(FIXTURE,raw,events)
    assert not issues,issues
    assert {'audio','audio2d','compressed_audio','interactive_music'}<={s['id'] for s in ir['features']}
    assert len(files)==2
    assert set(files.values())=={(FIXTURE/name).read_bytes() for name in ('intro.ogg','cue.mp3')}
    manifest,_,report=plan_packages(ir,files,{'version':1,'packages':[]},'browser')
    assert all(a['kind']=='audio' for a in manifest['assets'].values())
    assert sorted(f['roles'] for f in report['files'].values())==[['mp3'],['ogg']]
    for entry in ir['catalog'].values():
        if 'asset' in entry:
            assert entry['rate']==22050 and not entry['stereo']
    check_invalid(lambda: _shape('res://broken.mp3','.mp3',b'ID3\x01'),'AUDIO_FORMAT')
    check_invalid(lambda: _shape('res://broken.ogg','.ogg',b'OggS'),'AUDIO_FORMAT')
    invalid=copy.deepcopy(raw)
    invalid['catalog']['res://intro.ogg'].update(loop=True,offset=99)
    check_invalid(lambda:link(FIXTURE,invalid,events),'AUDIO_LOOP')
    invalid=copy.deepcopy(raw)
    invalid['catalog']['res://demo.tscn::Track']['initial']=99
    check_invalid(lambda:link(FIXTURE,invalid,events),'AUDIO_CLIP')
    check_invalid(lambda:link(FIXTURE,raw,events,['interactive_music']),'MODULE_DISABLED')
    for width in (3,4):
        # Exercise both channels, the sign bit and discarded precision.
        values=[-2**(width*8-1),-1,0,2**(width*8-1)-1,37,-37]
        path='res://deep.wav'
        with wave.open(str(work/'deep.wav'),'wb') as wav:
            wav.setparams((2,width,48000,0,'NONE','not compressed'))
            wav.writeframes(b''.join(v.to_bytes(width,'little',signed=True) for v in values))
        data={'catalog':{path:dict(kind='AudioStreamWAV',duration=3/48000,stereo=True,rate=48000)}}
        converted=prepare(work,data,None)
        assert data['catalog'][path]['source']['pcm_bits']==width*8
        with wave.open(io.BytesIO(next(iter(converted.values()))),'rb') as wav:
            assert wav.getparams()[:4]==(2,2,48000,3)
            assert wav.readframes(3)==b''.join((v>>(width*8-16)).to_bytes(2,'little',signed=True) for v in values)
    save(work/'native.json',result)
    (work/'generated.mjs').write_text(compile_js(ir),encoding='utf8')
    subprocess.run(['node',HOME/'tests/p6_audio.mjs',work],cwd=HOME,check=True)
    with (project/'project.godot').open('a',encoding='utf8') as cfg:
        cfg.write('\n[gdmini]\nlazy_resources=["res://bundled.tres"]\n')
    raw,events,issues=source.extract(project)
    assert not issues,issues
    embedded={path for path,item in raw['catalog'].items() if 'embedded' in item}
    assert len(embedded)==3,embedded
    linked,media,issues=link(project,raw,events)
    assert not issues,issues
    assert 'embedded' not in json.dumps(linked['catalog'])
    manifest,_,_=plan_packages(linked,media,{'version':1,'packages':[{'name':'later','roots':['res://bundled.tres']}]},'browser')
    for path in embedded:
        item=linked['catalog'][path]
        data=media[item['asset']]
        if item['kind']=='AudioStreamWAV':
            assert item['asset'] in manifest['packages']['later']['assets']
            with wave.open(io.BytesIO(data),'rb') as wav:
                assert wav.getparams()[:4]==(1,2,24000,12000)
                assert any(wav.readframes(12000))
        elif item['kind']=='AudioStreamOggVorbis':
            assert data.startswith(b'OggS') and b'vorbis' in data
        else:
            assert data==(FIXTURE/'cue.mp3').read_bytes()
    print(json.dumps({'bytes':report['total_bytes'],'estimated_pcm_f32_bytes':report['packages']['main']['decoded_bytes'],
                      'native':result},ensure_ascii=False,sort_keys=True))


if __name__=='__main__':
    root=Path(os.environ.get('GDMINI_AUDIO_WORK',HOME/'.work/p6-a')).resolve()
    root.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='audio-',dir=root) as temp:
        source.CACHE=Path(temp)
        compare(Path(temp))
