"""Audio optimization must opt in, preserve timing, and run before physical packaging."""
import copy
import io
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
from unittest.mock import patch
import wave

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import source
import audio
import audio_optimize as opt
from packages import plan_packages
from distribution import arrange
from source import Unsupported,save,sha


def reject(code,fn):
    try:
        fn()
    except Unsupported as error:
        assert error.issue['code']==code,error.issue
        return
    raise AssertionError('expected '+code)


def fixture(work):
    ir={'catalog':{},'graph':{},'project':{'entry':'res://menu.tscn'},
        'optional':['res://late/level.tscn'],'templates':{},'textures':{}}
    raw=ir['catalog']
    files={}
    for name,rate,count,width,channels in [
            ('cue',48000,4032,2,2),('loop',44100,8192,2,2),('tiny',48000,72,2,1),
            ('low',16000,1024,2,1),('mono',44100,2897,1,1),('high',48000,6099,3,2),
            ('shared',48000,4108,2,2),('duplicate',48000,4108,2,2)]:
        path='res://late/'+name+'.wav'
        samples=bytes([50,76,20,132,89,63,32,245])*((count*width*channels+7)//8)
        data=io.BytesIO()
        with wave.open(data,'wb') as out:
            out.setparams((channels,width,rate,0,'NONE','not compressed'))
            out.writeframes(samples[:count*width*channels])
        blob=data.getvalue()
        if name=='cue':
            blob=blob[:4]+struct.pack('<I',len(blob)-8+12)+blob[8:]+b'cue \x04\0\0\0\0\0\0\0'
        (work/'late').mkdir(exist_ok=True)
        (work/path[6:]).write_bytes(blob)
        raw[path]=dict(kind='AudioStreamWAV',duration=count/rate,rate=rate,
                       format=0 if width==1 else 1,stereo=channels==2,loop=int(name=='loop'),
                       begin=0,end=count-1 if name=='loop' else 0,panning=.5,dependencies=[])
    for name,length,bitrate,channels in [('intro',.4,192,2),('cheap',10.3,48,1),('song',10.5,192,2)]:
        path='res://late/'+name+'.mp3'
        subprocess.run([shutil.which('ffmpeg'),'-v','error','-nostdin','-f','lavfi','-i',
                        f'sine=frequency=523:sample_rate=44100:duration={length}',
                        '-ac',str(channels),'-c:a','libmp3lame','-b:a',f'{bitrate}k',
                        '-bitexact',work/path[6:]],check=True,timeout=30)
        raw[path]=dict(kind='AudioStreamMP3',duration=length,dependencies=[],offset=0.0,
                       loop=name=='song',beats=0,bpm=0,bar=4,panning=.5)
    raw['res://late/copy.mp3']=copy.deepcopy(raw['res://late/song.mp3'])
    raw['res://late/copy.mp3']['loop']=False
    shutil.copyfile(work/'late/song.mp3',work/'late/copy.mp3')
    files.update(audio.prepare(work,ir,None))
    for path,spec in raw.items():
        ir['graph'][path]={'kind':spec['kind'],'dependencies':[]}
    ir['graph']['res://menu.tscn']={'kind':'PackedScene','dependencies':[]}
    ir['graph']['res://late/level.tscn']={'kind':'PackedScene','dependencies':sorted(raw)}
    return ir,files


def compare(work,native):
    for bad in [None,{'ogg_rate':12000},{'wav_rate':48001},{'wav_rate':True},{'wav_rate':22050.0},
                {'wav_rate':7999},{'mp3_kbps':False},{'mp3_kbps':0},{'mp3_kbps':78}]:
        reject('AUDIO_OPTIMIZE_OPTIONS',lambda:opt.validate_audio_options(bad))
    ir,files=fixture(work)
    old=copy.deepcopy(ir)
    original=dict(files)
    options={'mp3_kbps':80,'wav_rate':22050}
    with patch.object(opt.shutil,'which',return_value=None):
        assert opt.optimize_audio(ir,files,{})==[]
        reject('AUDIO_OPTIMIZE_TOOL',lambda:opt.optimize_audio(ir,files,options))
    reject('AUDIO_OPTIMIZE_ORDER',lambda:opt.optimize_audio({**ir,'package_manifest':{}},files,options))
    invalid=dict(files)
    invalid[sorted(files)[-1]]+=b'\0'
    reject('AUDIO_OPTIMIZE_DATA',lambda:opt.optimize_audio(ir,invalid,options))
    assert ir==old and original==files
    song=ir['catalog']['res://late/song.mp3']
    segment={'catalog':{'res://song.mp3':song}}
    with patch.object(opt,'_decoded_frames',side_effect=[463050,463051]):
        row=opt.optimize_audio(segment,files,{'mp3_kbps':80})[0]
        assert row['status']=='skipped' and row['reason']=='duration_changed'
    assert ir==old and original==files
    rows=opt.optimize_audio(ir,files,options)
    assert json.loads(json.dumps(rows,allow_nan=False))==rows
    assert len(rows)==10
    assert sum(r['saved'] for r in rows)==sum(map(len,original.values()))-sum(map(len,files.values()))
    rules={'version':1,'packages':[{'name':'bonus','roots':['res://late/']}]}
    manifest,physical,attribution=plan_packages(ir,files,rules,'douyin')
    cases=[]
    results={}
    for r in rows:
        key=r['output']
        source_key=r['asset']
        content=files[key]
        assert sha(content)==key[7:-4]
        dest=manifest['assets'][key]['path']
        assert dest.startswith('packs/bonus/') and physical[dest]==content
        for path in r['sources']:
            name=Path(path).stem
            results[name]=r['reason']
            was=old['catalog'][path]
            spec=ir['catalog'][path]
            if r['status']=='skipped':
                assert key==source_key and content==original[source_key] and spec==was
                continue
            assert source_key not in files and key==spec['asset']
            for field in set(was)-{'asset'}:
                assert was[field]==spec[field],(field,was,spec)
            assert attribution['files'][key]['decoded_bytes']==r['output_frames']*4*r['channels']
            assert r['before']>r['after']
            if r['kind']=='AudioStreamMP3':
                assert r['channels']==2 and r['output_rate']==r['rate']==44100
                assert r['output_frames']==r['decoded_frames']==463050
            else:
                with wave.open(io.BytesIO(content),'rb') as wav:
                    assert wav.getframerate()==r['output_rate']==22050
                    assert wav.getnframes()==r['output_frames']
                    assert wav.getsampwidth()==(1 if name=='mono' else 2)
                    assert wav.getnchannels()==r['channels']
                    assert abs(r['duration']-r['output_duration'])<=.50001/22050
                if name=='high':
                    assert attribution['files'][key]['converted_from'][path]['pcm_bits']==24
        if r['status']=='optimized':
            (work/key).parent.mkdir(exist_ok=True)
            (work/key).write_bytes(content)
            (work/source_key).write_bytes(original[source_key])
            cases.append({**r,'input':str(work/source_key),'output':str(work/key)})
    assert results==dict(intro='short_mp3',cheap='no_savings',song='mp3_bitrate',copy='mp3_bitrate',
                         high='wav_resample',shared='wav_resample',duplicate='wav_resample',
                         loop='wav_timing_metadata',cue='wav_timing_metadata',tiny='short_wav',
                         low='no_upsampling',mono='wav_resample'),results
    assert len(cases)==4
    if native:
        save(work/'decode.json',cases)
        subprocess.run(['node',HOME/'tests/p6_audio_decode.mjs',work/'decode.json'],cwd=HOME,check=True,timeout=90)
    # The same linked source may be exported to several platforms. Selecting
    # an optimization for one export must never affect the following one.
    reusable={**old,'features':[{'id':'packages'}]}
    for field in options:
        profile={**rules,'media':{'audio':{field:options[field]}}}
        solo,separate,summary=arrange(reusable,original,profile,'douyin')
        report=summary['media']['encodings']
        # SDK subpackage entry scripts are counted at packaging time.
        delivered=sum(len(separate[s['path']]) for s in summary['files'].values())
        assert summary['media']['saved']==sum(map(len,original.values()))-delivered
        for r in report:
            path=r['sources'][0]
            expected=ir if (r['kind']=='AudioStreamMP3')==(field=='mp3_kbps') else old
            assert solo['catalog'][path]==expected['catalog'][path]
    default,unchanged,summary=arrange(reusable,original,rules,'browser')
    assert 'media' not in summary and default['catalog']==old['catalog']
    assert sorted(unchanged.values())==sorted(original.values()) and 'package_manifest' not in reusable
    reject('AUDIO_OPTIMIZE_OPTIONS',lambda:arrange(
        reusable,original,{**rules,'media':{'audio':{'mp3_kbps':78}}},'douyin'))
    print('Delivery variants:',len(rows),'unique inputs,',len(cases),'replacements,',
          sum(r['saved'] for r in rows),'bytes saved; defaults, guards, aliases and package digests passed')


if __name__=='__main__':
    base=Path(os.environ.get('GDMINI_AUDIO_WORK',HOME/'.work/p6-a')).resolve()
    base.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='audio-opt-',dir=base) as folder:
        source.CACHE=Path(folder)
        compare(Path(folder),'--native-window' in sys.argv)
