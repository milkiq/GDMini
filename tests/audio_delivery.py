"""Exercise the delivery boundary with silent PCM, independent of Godot and the JS compiler."""
from copy import deepcopy
from io import BytesIO
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import wave

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import audio_optimize as opt
import cli
from source import Unsupported,read,sha

ENTRY='res://main.tscn'
TRACK='res://late/quiet.wav'
ALIAS='res://late/shared.wav'
SPLIT=dict(version=1,packages=[dict(name='late',roots=['res://late/'])])
OPTIONS=dict(wav_to_mp3_kbps=96,mp3_kbps=64,wav_rate=11025)


def fixture(seconds=49,chunk=b'',rate=22050):
    buf=BytesIO()
    with wave.open(buf,'wb') as wav:
        wav.setparams((1,2,rate,0,'NONE','not compressed'))
        wav.writeframes(bytes(2*rate*seconds))
    data=buf.getvalue()
    if chunk:
        data=data[:4]+(len(data)-8+len(chunk)).to_bytes(4,'little')+data[8:]+chunk
    key='assets/'+sha(data)+'.wav'
    spec=dict(kind='AudioStreamWAV',rate=rate,frames=rate*seconds,duration=seconds,
              stereo=False,loop=0,begin=0,end=0,asset=key)
    graph={ENTRY:dict(kind='PackedScene'),TRACK:dict(kind=spec['kind']),ALIAS:dict(kind=spec['kind'])}
    ir=dict(project=dict(entry=ENTRY,width=128,height=64),templates={},graph=graph,
            features=[],catalog={TRACK:spec,ALIAS:spec.copy()})
    return ir,{key:data}


def payload(work,ir,files,target,rules):
    # Keep actual media processing, package planning, reports, files and ZIP.
    # Stub only JS generation and the external bundler.
    features=[dict(id='packages')] if rules is not None else []
    with patch.object(cli,'compile_js',return_value=''),patch.object(cli,'subprocess') as bundler:
        bundler.run.return_value=subprocess.CompletedProcess(['node'],0,stderr=b'')
        members=cli.build_payload(work,target,dict(ir,features=features),files,rules=rules)
    layout=read(work/'report/packages.json') if rules is not None else None
    return members,read(work/'report/linked.json'),layout


class Delivery(unittest.TestCase):
    def unchanged(self,target,rules,seconds):
        ir,files=fixture(seconds)
        key,data=next(iter(files.items()))
        expected=None
        for ffmpeg in ('ffmpeg',None):
            with TemporaryDirectory() as tmp,patch('shutil.which',return_value=ffmpeg) as lookup:
                work=Path(tmp)
                members,linked,layout=payload(work,ir,files,target,rules)
                lookup.assert_not_called()
                path=layout['files'][key]['path'] if layout else key
                self.assertEqual((work/'payload'/path).read_bytes(),data)
                self.assertEqual(members[path],dict(bytes=len(data),sha256=sha(data)))
                self.assertEqual(linked['catalog'],ir['catalog'])
                result=(members,linked,layout,sha((work/'export.zip').read_bytes()))
                if expected is not None:
                    self.assertEqual(result,expected)
                expected=result

    def test_no_automatic_conversion_across_two_mib(self):
        for target in ('wechat','douyin','taptap'):
            for rules in (None,SPLIT):
                for seconds in (47,49):
                    with self.subTest(target=target,rules=rules,seconds=seconds):
                        self.unchanged(target,rules,seconds)

    def test_no_implicit_defaults_and_disable_preserves_settings(self):
        for audio in ({},{'enabled':True},dict(OPTIONS,enabled=False),{'mp3_kbps':80}):
            with self.subTest(audio=audio):
                self.unchanged('wechat',dict(SPLIT,media={'audio':audio}),49)
        self.unchanged('wechat',dict(SPLIT,media={'images':{'min_bytes':0}}),49)
        for invalid in ({'enabled':0},{'enabled':'false'},{'wav_to_mp3_kbps':77}):
            with self.assertRaisesRegex(Unsupported,'AUDIO_OPTIMIZE_OPTIONS'):
                opt.validate_audio_options(invalid)

    def test_missing_encoder_blocks_explicit_conversion(self):
        ir,files=fixture()
        initial=deepcopy(ir),files.copy()
        with TemporaryDirectory() as tmp,patch('shutil.which',return_value=None):
            with self.assertRaisesRegex(Unsupported,'AUDIO_OPTIMIZE_TOOL.*ffmpeg.*enabled'):
                payload(Path(tmp),ir,files,'wechat',dict(SPLIT,media={'audio':OPTIONS}))
            self.assertFalse((Path(tmp)/'payload').exists())
        self.assertEqual((ir,files),initial)

    def test_unknown_encoder_version_blocks_before_conversion(self):
        ir,files=fixture(8)
        initial=deepcopy(ir),files.copy()
        with patch('shutil.which',return_value='ffmpeg'),patch.object(opt.subprocess,'run') as run:
            run.return_value=subprocess.CompletedProcess([],0,b'unknown\n',b'')
            with self.assertRaisesRegex(Unsupported,'AUDIO_OPTIMIZE_TOOL.*version'):
                opt.optimize_audio(ir,files,OPTIONS)
            run.assert_called_once()
            self.assertEqual(run.call_args.args[0][-1],'-version')
        self.assertEqual((ir,files),initial)

    def test_timing_on_any_alias_or_in_wav_protects_both_encodings(self):
        for timing in ({'loop':1},{'begin':8},{'end':100},b'cue ',b'smpl',b'plst',b'bext',b'iXML',b'acid'):
            chunk=timing+b'\x04\0\0\0\0\0\0\0' if isinstance(timing,bytes) else b''
            ir,files=fixture(8,chunk)
            if not chunk:
                ir['catalog'][ALIAS].update(timing)
            initial=deepcopy(ir),files.copy()
            with self.subTest(timing=timing),patch('shutil.which') as lookup:
                row,=opt.optimize_audio(ir,files,OPTIONS)
                self.assertEqual(row['reason'],'wav_timing_metadata')
                self.assertEqual(row['output'],row['asset'])
                self.assertEqual((ir,files),initial)
                lookup.assert_not_called()

    def test_wav_parameters_and_one_version_probe_per_build(self):
        ir,files=fixture(1)
        other,extra=fixture(2)
        ir['catalog'][ALIAS]=other['catalog'][ALIAS]
        files.update(extra)
        # Emulate only the executable so this report contract also runs without FFmpeg.
        def encode(args,**kwargs):
            if args[-1]=='-version':
                return subprocess.CompletedProcess(args,0,b'ffmpeg version test-1 Build\n',b'')
            self.assertEqual(args[-1],'pipe:1')
            return subprocess.CompletedProcess(args,0,bytes(len(kwargs['input'])//2),b'')

        rules=dict(version=1,packages=[],media={'audio':OPTIONS})
        with TemporaryDirectory() as tmp,patch('shutil.which',return_value='ffmpeg') as lookup, \
                patch.object(opt.subprocess,'run',side_effect=encode) as run:
            members,linked,layout=payload(Path(tmp),ir,files,'wechat',rules)
            lookup.assert_called_once_with('ffmpeg')
            commands=[call.args[0] for call in run.call_args_list]
            self.assertEqual(len(commands),3)
            self.assertEqual(commands[0][-1],'-version')
            rows=layout['media']['encodings']
            self.assertEqual(len(rows),2)
            for row,cmd in zip(rows,commands[1:]):
                self.assertEqual(row['ffmpeg_version'],'test-1')
                self.assertEqual(row['encoder'],'pcm_s16le')
                self.assertEqual(row['parameters'],cmd[cmd.index('-af'):-1])
                self.assertEqual(row['reason'],'wav_resample')
                self.assertEqual(row['output_rate'],11025)
                self.assertEqual(row['output_frames']*2,row['frames'])
                self.assertEqual(members[row['output']]['bytes'],row['after'])
                self.assertEqual(linked['catalog'][row['sources'][0]]['rate'],22050)

    def test_real_mp3_delivery_and_repeated_optimization(self):
        tool=shutil.which('ffmpeg')
        if not tool or b'libmp3lame' not in subprocess.check_output([tool,'-hide_banner','-encoders'],timeout=30):
            self.skipTest('optional ffmpeg with libmp3lame unavailable')
        version=subprocess.check_output([tool,'-version'],timeout=30).split()[2].decode()
        ir,files=fixture(12)
        initial=deepcopy(ir),files.copy()
        with TemporaryDirectory() as tmp,patch.object(opt.subprocess,'run',wraps=subprocess.run) as run:
            work=Path(tmp)
            members,linked,layout=payload(work,ir,files,'douyin',dict(SPLIT,media={'audio':OPTIONS}))
            row,=layout['media']['encodings']
            encodes=[c.args[0] for c in run.call_args_list if 'libmp3lame' in c.args[0]]
            self.assertEqual(len(encodes),1)
            cmd=encodes[0]
            self.assertEqual(row['parameters'],cmd[cmd.index('-map_metadata'):-1])
            self.assertEqual((row['ffmpeg_version'],row['encoder']),(version,'libmp3lame'))
            self.assertEqual((row['reason'],row['mp3_kbps'],row['output_rate']),('wav_to_mp3',96,44100))
            self.assertEqual(row['sources'],[TRACK,ALIAS])
            self.assertEqual(row['output_frames'],44100*12)
            path='packs/late/'+row['output']
            data=(work/'payload'/path).read_bytes()
            self.assertEqual(members[path],dict(bytes=row['after'],sha256=sha(data)))
            self.assertEqual(layout['media']['saved'],row['before']-len(data))
            self.assertEqual((ir,files),initial)
            self.assertEqual(linked['catalog'][TRACK]['kind'],'AudioStreamWAV')
            self.assertEqual(linked['catalog'][TRACK]['rate'],22050)
            with patch('shutil.which') as lookup:
                again,=opt.optimize_audio(dict(catalog=linked['catalog']),{row['output']:data},OPTIONS)
                self.assertEqual(again['reason'],'already_optimized')
                self.assertEqual(again['rate'],row['output_rate'])
                lookup.assert_not_called()

        # A native MP3 uses only mp3_kbps, with the original loop and frame count intact.
        spec=dict(kind='AudioStreamMP3',asset=row['output'],rate=44100,frames=44100*12,
                  stereo=False,duration=12,loop=True,offset=1.5)
        mp3,=opt.optimize_audio(dict(catalog={'res://music.mp3':spec}),{spec['asset']:data},OPTIONS)
        self.assertEqual((mp3['reason'],mp3['mp3_kbps'],mp3['encoder']),('mp3_bitrate',64,'libmp3lame'))
        self.assertEqual(mp3['decoded_frames'],mp3['output_frames'])
        self.assertEqual((spec['loop'],spec['offset']),(True,1.5))

        with patch.object(opt,'_decoded_frames',return_value=44100*12-1):
            rejected,=opt.optimize_audio(ir,files,OPTIONS)
        self.assertEqual(rejected['reason'],'duration_changed')
        self.assertEqual(rejected['candidate_frames'],rejected['expected_frames']-1)
        self.assertEqual((ir,files),initial)

        ir,files=fixture(18,rate=8000)
        initial=deepcopy(ir),files.copy()
        larger,=opt.optimize_audio(ir,files,{'wav_to_mp3_kbps':320})
        self.assertEqual(larger['reason'],'no_savings')
        self.assertEqual(larger['output'],larger['asset'])
        self.assertGreater(larger['candidate_bytes'],larger['after'])
        self.assertTrue({'output_rate','output_frames','output_duration'}.isdisjoint(larger))
        self.assertEqual((ir,files),initial)


if __name__=='__main__':
    unittest.main()
