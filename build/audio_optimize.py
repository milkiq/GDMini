"""Optional, build-time audio delivery variants. The linked Godot API stays intact."""
from collections import defaultdict
from functools import cached_property
import io
import math
from pathlib import Path
import shutil
import subprocess
import wave

import source
from audio import _shape,_EXTENSIONS
from source import check,sha

_BITRATES=(32,40,48,56,64,80,96,112,128,160,192,224,256,320)
_LOCATION='packages.media.audio'


def validate_audio_options(options):
    check(isinstance(options,dict) and not set(options)-{'enabled','mp3_kbps','wav_rate','wav_to_mp3_kbps'},
          'AUDIO_OPTIMIZE_OPTIONS',_LOCATION,'expected enabled, mp3_kbps, wav_rate and/or wav_to_mp3_kbps')
    check(type(options.get('enabled',True)) is bool,'AUDIO_OPTIMIZE_OPTIONS',_LOCATION,
          'enabled','expected a boolean')
    for name in ('mp3_kbps','wav_to_mp3_kbps'):
        if name not in options:
            continue
        rate=options[name]
        check(type(rate) is int and rate in _BITRATES,'AUDIO_OPTIMIZE_OPTIONS',_LOCATION,
              name,'expected one of '+', '.join(map(str,_BITRATES)))
    if 'wav_rate' in options:
        rate=options['wav_rate']
        check(type(rate) is int and 8000<=rate<=48000,'AUDIO_OPTIMIZE_OPTIONS',_LOCATION,
              'wav_rate','expected an integer from 8000 through 48000 Hz')


class _FFmpeg:
    """Resolve the encoder once per export, only for eligible streams."""
    @cached_property
    def path(self):
        tool=shutil.which('ffmpeg')
        check(tool,'AUDIO_OPTIMIZE_TOOL',_LOCATION,'ffmpeg',
              'Add ffmpeg to PATH (with libmp3lame for MP3) or set packages.media.audio.enabled to false')
        return tool

    @cached_property
    def version(self):
        header=self.run(_LOCATION,['-version']).decode('utf8','replace').splitlines()
        fields=header[0].split() if header else []
        check(len(fields)>=3 and fields[:2]==['ffmpeg','version'],'AUDIO_OPTIMIZE_TOOL',
              _LOCATION,'ffmpeg','Could not determine ffmpeg version')
        return fields[2]

    def run(self,key,args,stdin=b''):
        try:
            result=subprocess.run([self.path,'-nostdin','-hide_banner','-v','error','-xerror',*args],
                                  input=stdin,capture_output=True,timeout=240,
                                  creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        except (OSError,subprocess.TimeoutExpired) as e:
            check(False,'AUDIO_OPTIMIZE_TOOL',key,'ffmpeg',str(e)[:350])
        code='AUDIO_OPTIMIZE_TOOL' if args==['-version'] else 'AUDIO_OPTIMIZE_CODEC'
        check(result.returncode==0,code,key,'ffmpeg',result.stderr.decode('utf8','replace').strip()[:500])
        return result.stdout


def _decoded_frames(tool,key,path,rate,channels):
    # Never infer playback duration from bitrate or container duration.
    # The MP3 decoder consumes gapless delay and padding only on seekable
    # input. Count PCM samples without storing the full track in memory.
    rows=tool.run(key,['-protocol_whitelist','file','-f','mp3','-i',path,'-map','0:a:0',
                       '-c:a','pcm_s16le','-f','framecrc','pipe:1']).splitlines()
    valid=('#tb 0: 1/'+str(rate)).encode() in rows
    total=0
    for row in rows:
        if row.startswith(b'#'):
            continue
        fields=[field.strip() for field in row.split(b',')]
        check(len(fields)>=6 and fields[0]==b'0' and fields[3].isdigit() and fields[4].isdigit(),
              'AUDIO_OPTIMIZE_VERIFY',key,'unexpected PCM frame metadata')
        count=int(fields[3])
        valid=valid and int(fields[4])==count*channels*2
        total+=count
    check(valid and total>0,'AUDIO_OPTIMIZE_VERIFY',key,'decoded sample format differs')
    return total


def _smaller_encoding(row,data,rate,frames,reason):
    if len(data)>=row['before']:
        row['candidate_bytes']=len(data)
        return None,'no_savings'
    row.update(output_rate=rate,output_frames=frames,output_duration=frames/rate)
    return data,reason


def _encode_mp3(tool,key,original,rate,frames,kbps,row):
    channels=row['channels']
    output=original.with_name('output.mp3')
    # Report the exact output options, without machine-specific temporary paths.
    params=['-map_metadata','-1','-map_chapters','-1','-c:a','libmp3lame',
            '-ar',str(rate),'-ac',str(channels),'-b:a',str(kbps)+'k',
            '-write_xing','1','-bitexact','-f','mp3']
    row.update(encoder='libmp3lame',ffmpeg_version=tool.version,parameters=params,mp3_kbps=kbps)
    tool.run(key,['-protocol_whitelist','file','-f',original.suffix[1:],'-i',original,
                  '-map','0:a:0',*params,output])
    check(output.is_file(),'AUDIO_OPTIMIZE_CODEC',key,'ffmpeg produced no MP3')
    data=output.read_bytes()
    check(_shape(key,'.mp3',data)==(rate,channels),'AUDIO_OPTIMIZE_VERIFY',key,'MP3 format changed')
    delivered=_decoded_frames(tool,key,output,rate,channels)
    if delivered!=frames:
        row.update(candidate_frames=delivered,expected_frames=frames)
        return None,'duration_changed'
    return _smaller_encoding(row,data,rate,delivered,'wav_to_mp3' if original.suffix=='.wav' else 'mp3_bitrate')


def _mp3(tool,key,content,specs,kbps,row):
    if kbps is None:
        return None,'disabled'
    rate,channels=row['rate'],row['channels']
    if row['duration']<=10:
        return None,'short_mp3'
    if rate not in (32000,44100,48000):
        return None,'non_mpeg1_rate'
    check(_shape(key,'.mp3',content)==(rate,channels),'AUDIO_OPTIMIZE_DATA',key,'MP3 channel count or rate')
    with source.temp_dir(prefix='mp3-') as temp:
        original=Path(temp)/'original.mp3'
        original.write_bytes(content)
        frames=_decoded_frames(tool,key,original,rate,channels)
        row.update(decoded_frames=frames,mp3_kbps=kbps)
        if frames<=10*rate:
            return None,'short_mp3'
        if any(s['loop'] and not 0<=s['offset']<frames/rate for s in specs):
            return None,'loop_offset'
        if len(content)*8*rate<=kbps*1000*frames:
            return None,'no_savings'
        return _encode_mp3(tool,key,original,rate,frames,kbps,row)


def _timed_wav(data):
    # Rebuilding an ordinary WAV header discards its optional chunks. Do
    # not strip sampler loops, cues, edit lists or timecode information.
    cursor=12
    while cursor+8<=len(data):
        if data[cursor:cursor+4] in (b'smpl',b'cue ',b'plst',b'bext',b'iXML',b'acid'):
            return True
        size=int.from_bytes(data[cursor+4:cursor+8],'little')
        cursor+=8+size+(size&1)
    return False


def _wav(tool,key,content,specs,options,row):
    kbps=options.get('wav_to_mp3_kbps')
    hz=options.get('wav_rate')
    if kbps is None and hz is None:
        return None,'disabled'
    if any(s['loop'] or s['begin'] or s['end'] for s in specs) or _timed_wav(content):
        return None,'wav_timing_metadata'
    # Choose at most one encoding per original. Smaller clips can still use
    # an explicitly requested WAV downsample when MP3 is ineligible.
    if kbps is not None and len(content)>=262144:
        rate=row['rate']
        target_rate=rate if rate in (32000,44100,48000) else 44100
        frames=(row['frames']*target_rate+rate//2)//rate
        with source.temp_dir(prefix='wav2mp3-') as temp:
            original=Path(temp)/'original.wav'
            original.write_bytes(content)
            return _encode_mp3(tool,key,original,target_rate,frames,kbps,row)
    if hz is None:
        return None,'small_wav'
    if hz>=row['rate']:
        return None,'no_upsampling'
    try:
        with wave.open(io.BytesIO(content),'rb') as wav:
            channels,width,rate,frames,codec,_=wav.getparams()
            samples=wav.readframes(frames)
    except (wave.Error,EOFError,ValueError) as e:
        check(False,'AUDIO_OPTIMIZE_DATA',key,'expected PCM WAV',str(e))
    check(codec=='NONE' and width in (1,2) and (channels,rate,frames)==
          (row['channels'],row['rate'],row['frames']) and len(samples)==frames*channels*width,
          'AUDIO_OPTIMIZE_DATA',key,'WAV data differs from linked metadata')
    # Round to the nearest output sample. Only the delivery copy changes.
    # The duration, original mix rate and loop fields remain script-visible.
    target=(frames*hz+rate//2)//rate
    if target<128:
        return None,'short_wav'
    fmt='u8' if width==1 else 's16le'
    filters=f'aresample={hz},apad=whole_len={target},atrim=end_sample={target}'
    encoder='pcm_'+fmt
    params=['-af',filters,'-ar',str(hz),'-ac',str(channels),'-c:a',encoder,'-f',fmt]
    row.update(encoder=encoder,ffmpeg_version=tool.version,parameters=params)
    output=tool.run(key,['-protocol_whitelist','pipe','-f',fmt,'-ar',str(rate),
                         '-ac',str(channels),'-i','pipe:0','-map','0:a:0',*params,'pipe:1'],samples)
    check(len(output)==target*channels*width and 2*abs(target*rate-frames*hz)<=rate,
          'AUDIO_OPTIMIZE_VERIFY',key,'WAV resampling changed the expected duration')
    result=io.BytesIO()
    with wave.open(result,'wb') as wav:
        wav.setparams((channels,width,hz,0,'NONE','not compressed'))
        wav.writeframes(output)
    row['pcm_bits']=width*8
    return _smaller_encoding(row,result.getvalue(),hz,target,'wav_resample')


def _delivery_format(key,spec):
    # Different originals may converge on one delivery file. Compare the
    # physical format, without changing the Godot stream's class or timing.
    ext=_EXTENSIONS[spec['kind']]
    timing=spec.get('delivery',spec)
    if 'delivery' in spec and ext=='.wav' and key.endswith('.mp3'):
        ext='.mp3'
    return ext,timing['rate'],timing['frames'],timing['duration'],spec['stereo']


def optimize_audio(ir,files,options):
    """Replace content-addressed audio before package ownership and hashing.

    Inputs are the export's private copies. All file changes are staged so an
    invalid stream or a failed external tool cannot leave a half-updated IR.
    """
    validate_audio_options(options)
    if not options.get('enabled',True) or options.keys()<={'enabled'}:
        return []
    check('package_manifest' not in ir,'AUDIO_OPTIMIZE_ORDER',_LOCATION,'run before package planning')
    tool=_FFmpeg()
    groups=defaultdict(list)
    for path,spec in sorted(ir.get('catalog',{}).items()):
        if spec['kind'] in _EXTENSIONS:
            groups[spec['asset']].append((path,spec))
    report=[]
    pending={}
    for key,refs in sorted(groups.items()):
        spec=refs[0][1]
        content=files.get(key)
        kind=spec['kind']
        specs=[s for _,s in refs]
        shape=_delivery_format(key,spec)
        ext,rate,frames,duration,stereo=shape
        check(isinstance(content,bytes) and key=='assets/'+sha(content)+ext,
              'AUDIO_OPTIMIZE_DATA',key,'invalid or missing content-addressed audio')
        check(all(_delivery_format(key,s)==shape for s in specs) and
              rate>0 and frames>0 and math.isfinite(duration) and duration>0,
              'AUDIO_OPTIMIZE_DATA',key,'inconsistent audio metadata')
        row=dict(asset=key,output=key,kind=kind,sources=[p for p,_ in refs],
                 before=len(content),after=len(content),saved=0,status='skipped',
                 rate=rate,channels=2 if stereo else 1,frames=frames,duration=duration)
        if any('delivery' in s for s in specs):
            data,reason=None,'already_optimized'
        elif kind=='AudioStreamMP3':
            data,reason=_mp3(tool,key,content,specs,options.get('mp3_kbps'),row)
        elif kind=='AudioStreamWAV':
            data,reason=_wav(tool,key,content,specs,options,row)
        else:
            data,reason=None,'preserve_ogg'
        row['reason']=reason
        if data is not None:
            out_ext='.mp3' if reason=='wav_to_mp3' else ext
            target='assets/'+sha(data)+out_ext
            check(target not in files or files[target]==data,'AUDIO_OPTIMIZE_DATA',target,'asset collision')
            row.update(output=target,after=len(data),status='optimized',saved=len(content)-len(data))
            pending[key]=(row,specs,data)
        report.append(row)
    for key in pending:
        del files[key]
    for row,specs,data in pending.values():
        target=row['output']
        if target in files:
            row.update(shared_output=True,saved=row['before'])
        files[target]=data
        for spec in specs:
            spec['asset']=target
            spec['delivery']=dict(rate=row['output_rate'],frames=row['output_frames'],
                                  duration=row['output_duration'])
    return report
