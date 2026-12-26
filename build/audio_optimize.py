"""Optional, build-time audio delivery variants. The linked Godot API stays intact."""
from collections import defaultdict
import io
import math
from pathlib import Path
import shutil
import subprocess
import tempfile
import wave

import source
from audio import _shape,_EXTENSIONS
from source import check,sha

_BITRATES=(32,40,48,56,64,80,96,112,128,160,192,224,256,320)
_LOCATION='packages.media.audio'


def validate_audio_options(options):
    check(isinstance(options,dict) and not set(options)-{'mp3_kbps','wav_rate','wav_to_mp3_kbps'},
          'AUDIO_OPTIMIZE_OPTIONS',_LOCATION,'expected mp3_kbps, wav_rate and/or wav_to_mp3_kbps')
    if 'mp3_kbps' in options:
        rate=options['mp3_kbps']
        check(type(rate) is int and rate in _BITRATES,'AUDIO_OPTIMIZE_OPTIONS',_LOCATION,
              'mp3_kbps','expected one of '+', '.join(map(str,_BITRATES)))
    if 'wav_to_mp3_kbps' in options:
        rate=options['wav_to_mp3_kbps']
        check(type(rate) is int and rate in _BITRATES,'AUDIO_OPTIMIZE_OPTIONS',_LOCATION,
              'wav_to_mp3_kbps','expected one of '+', '.join(map(str,_BITRATES)))
    if 'wav_rate' in options:
        rate=options['wav_rate']
        check(type(rate) is int and 8000<=rate<=48000,'AUDIO_OPTIMIZE_OPTIONS',_LOCATION,
              'wav_rate','expected an integer from 8000 through 48000 Hz')


def _run(tool,key,args,stdin=b''):
    try:
        result=subprocess.run([tool,'-nostdin','-hide_banner','-v','error','-xerror',*args],
                              input=stdin,capture_output=True,timeout=240,
                              creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    except (OSError,subprocess.TimeoutExpired) as e:
        check(False,'AUDIO_OPTIMIZE_TOOL',key,'ffmpeg',str(e)[:350])
    check(result.returncode==0,'AUDIO_OPTIMIZE_CODEC',key,'ffmpeg',
          result.stderr.decode('utf8','replace').strip()[:500])
    return result.stdout


def _decoded_frames(tool,key,path,rate,channels):
    # Never infer playback duration from bitrate or container duration.
    # The MP3 decoder consumes gapless delay and padding only on seekable
    # input. Count PCM samples without storing the full track in memory.
    rows=_run(tool,key,['-protocol_whitelist','file','-f','mp3','-i',path,'-map','0:a:0',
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
        output=Path(temp)/'output.mp3'
        original.write_bytes(content)
        frames=_decoded_frames(tool,key,original,rate,channels)
        row.update(decoded_frames=frames,mp3_kbps=kbps)
        if frames<=10*rate:
            return None,'short_mp3'
        if any(s['loop'] and not 0<=s['offset']<frames/rate for s in specs):
            return None,'loop_offset'
        if len(content)*8*rate<=kbps*1000*frames:
            return None,'no_savings'
        _run(tool,key,['-protocol_whitelist','file','-f','mp3','-i',original,'-map','0:a:0',
                       '-map_metadata','-1','-map_chapters','-1','-c:a','libmp3lame',
                       '-ar',str(rate),'-ac',str(channels),'-b:a',str(kbps)+'k',
                       '-write_xing','1','-bitexact','-f','mp3',output])
        check(output.is_file(),'AUDIO_OPTIMIZE_CODEC',key,'ffmpeg produced no MP3')
        data=output.read_bytes()
        check(_shape(key,'.mp3',data)==(rate,channels),'AUDIO_OPTIMIZE_VERIFY',key,'MP3 format changed')
        delivered=_decoded_frames(tool,key,output,rate,channels)
        if delivered!=frames:
            return None,'duration_changed'
        row.update(output_rate=rate,output_frames=delivered,output_duration=delivered/rate)
        return data,'mp3_bitrate'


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


def _wav_to_mp3(tool,key,content,specs,kbps,row):
    if kbps is None:
        return None,'disabled'
    if len(content)<262144:
        return None,'small_wav'
    rate,channels=row['rate'],row['channels']
    target_rate=rate if rate in (32000,44100,48000) else 44100
    with source.temp_dir(prefix='wav2mp3-') as temp:
        original=Path(temp)/'original.wav'
        output=Path(temp)/'output.mp3'
        original.write_bytes(content)
        _run(tool,key,['-protocol_whitelist','file','-f','wav','-i',original,'-map','0:a:0',
                       '-map_metadata','-1','-map_chapters','-1','-c:a','libmp3lame',
                       '-ar',str(target_rate),'-ac',str(channels),'-b:a',str(kbps)+'k',
                       '-write_xing','1','-bitexact','-f','mp3',output])
        check(output.is_file(),'AUDIO_OPTIMIZE_CODEC',key,'ffmpeg produced no MP3')
        data=output.read_bytes()
        check(_shape(key,'.mp3',data)==(target_rate,channels),'AUDIO_OPTIMIZE_VERIFY',key,'transcoded MP3 format invalid')
        delivered=_decoded_frames(tool,key,output,target_rate,channels)
        row.update(mp3_kbps=kbps,output_rate=target_rate,output_frames=delivered,output_duration=delivered/target_rate)
        return data,'wav_to_mp3'


def _wav(tool,key,content,specs,hz,row):
    if hz is None:
        return None,'disabled'
    if hz>=row['rate']:
        return None,'no_upsampling'
    if any(s['loop'] or s['begin'] or s['end'] for s in specs) or _timed_wav(content):
        return None,'wav_timing_metadata'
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
    output=_run(tool,key,['-protocol_whitelist','pipe','-f',fmt,'-ar',str(rate),
                          '-ac',str(channels),'-i','pipe:0','-map','0:a:0','-af',filters,
                          '-ar',str(hz),'-ac',str(channels),'-f',fmt,'pipe:1'],samples)
    check(len(output)==target*channels*width and 2*abs(target*rate-frames*hz)<=rate,
          'AUDIO_OPTIMIZE_VERIFY',key,'WAV resampling changed the expected duration')
    result=io.BytesIO()
    with wave.open(result,'wb') as wav:
        wav.setparams((channels,width,hz,0,'NONE','not compressed'))
        wav.writeframes(output)
    row.update(output_rate=hz,output_frames=target,output_duration=target/hz,pcm_bits=width*8)
    return result.getvalue(),'wav_resample'


def optimize_audio(ir,files,options):
    """Replace content-addressed audio before package ownership and hashing.

    Inputs are the export's private copies. All file changes are staged so an
    invalid stream or a failed external tool cannot leave a half-updated IR.
    """
    validate_audio_options(options)
    if not options:
        return []
    tool=shutil.which('ffmpeg')
    check(tool,'AUDIO_OPTIMIZE_TOOL',_LOCATION,'ffmpeg',
          'Add ffmpeg with libmp3lame to PATH or disable audio optimization')
    check('package_manifest' not in ir,'AUDIO_OPTIMIZE_ORDER',_LOCATION,'run before package planning')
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
        ext=_EXTENSIONS[kind]
        check(isinstance(content,bytes) and key=='assets/'+sha(content)+ext,
              'AUDIO_OPTIMIZE_DATA',key,'invalid or missing content-addressed audio')
        specs=[s for _,s in refs]
        fields=('kind','rate','frames','stereo','duration')
        check(all(all(s[k]==spec[k] for k in fields) for s in specs) and
              spec['rate']>0 and spec['frames']>0 and math.isfinite(spec['duration']) and spec['duration']>0,
              'AUDIO_OPTIMIZE_DATA',key,'inconsistent audio metadata')
        row=dict(asset=key,output=key,kind=kind,sources=[p for p,_ in refs],
                 before=len(content),after=len(content),saved=0,status='skipped',
                 rate=spec['rate'],channels=2 if spec['stereo'] else 1,
                 frames=spec['frames'],duration=spec['duration'])
        out_ext=ext
        if any('delivery' in s for s in specs):
            data,reason=None,'already_optimized'
        elif kind=='AudioStreamMP3':
            data,reason=_mp3(tool,key,content,specs,options.get('mp3_kbps'),row)
        elif kind=='AudioStreamWAV':
            if options.get('wav_to_mp3_kbps') is not None:
                data,reason=_wav_to_mp3(tool,key,content,specs,options.get('wav_to_mp3_kbps'),row)
                if data is not None:
                    out_ext='.mp3'
            if (options.get('wav_to_mp3_kbps') is None or data is None) and options.get('wav_rate') is not None:
                data,reason=_wav(tool,key,content,specs,options.get('wav_rate'),row)
            elif options.get('wav_to_mp3_kbps') is None:
                data,reason=None,'disabled'
        else:
            data,reason=None,'preserve_ogg'
        if data is not None and len(data)>=len(content):
            data,reason=None,'no_savings'
        row['reason']=reason
        if data is not None:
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
