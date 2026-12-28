"""Preserve imported samples and link shared or generated audio streams."""
import io
import math
import base64
import struct
import wave
from source import check, sha
from catalog import AUDIO_TYPES, AUDIO_EFFECT_TYPES

_EXTENSIONS={'AudioStreamWAV':'.wav','AudioStreamMP3':'.mp3','AudioStreamOggVorbis':'.ogg'}


def _ogg_table():
    # Xiph Ogg framing uses an unreflected page CRC with zero initial value.
    for value in range(256):
        crc=value << 24
        for _ in range(8):
            crc=((crc << 1) ^ (0x04c11db7 if crc & 0x80000000 else 0)) & 0xffffffff
        yield crc


_OGG_CRC=tuple(_ogg_table())


def _ogg(path,data):
    """Recreate only Ogg framing. Original Vorbis packets and granules survive."""
    pages=data['pages']
    check(pages and len(pages)==len(data['granules']),'AUDIO_OGG',path,'invalid granule table')
    result=bytearray()
    sequence=0
    for i,(encoded,granule) in enumerate(zip(pages,data['granules'])):
        packets=[base64.b64decode(packet,validate=True) for packet in encoded]
        segments=bytearray()
        for packet in packets:
            full,last=divmod(len(packet),255)
            segments.extend(b'\xff'*full)
            segments.append(last)
        payload=b''.join(packets)
        cursor=0
        for start in range(0,len(segments),255):
            lace=segments[start:start+255]
            complete=start+len(lace)==len(segments)
            flags=2 if not sequence else 0
            if start and segments[start-1]==255:
                flags|=1
            if complete and i+1==len(pages):
                flags|=4
            header=struct.pack('<4sBBqIIIB',b'OggS',0,flags,granule if complete else -1,
                               1,sequence,0,len(lace))
            end=cursor+sum(lace)
            page=header+lace+payload[cursor:end]
            crc=0
            for byte in page:
                crc=((crc<<8)&0xffffffff)^_OGG_CRC[(crc>>24)^byte]
            result.extend(page[:22]+struct.pack('<I',crc)+page[26:])
            sequence+=1
            cursor=end
    return bytes(result)


def _embedded(path,ext,spec):
    data=spec.pop('embedded')
    if ext=='.ogg':
        return _ogg(path,data)
    samples=base64.b64decode(data['bytes'],validate=True)
    if ext=='.mp3':
        return samples
    width=data['width']
    if width==1:
        samples=bytes(value^128 for value in samples)  # Internal 8-bit PCM is signed.
    result=io.BytesIO()
    with wave.open(result,'wb') as out:
        out.setparams((2 if spec['stereo'] else 1,width,spec['rate'],0,'NONE','not compressed'))
        out.writeframes(samples)
    return result.getvalue()


def _pcm16(samples,width,channels,rate):
    # Godot 4.8 audio_stream_wav.cpp keeps the high 16 bits of integer PCM.
    # Interleave the same two bytes without normalizing, resampling or dithering.
    pcm=bytearray(len(samples)//width*2)
    pcm[::2]=samples[width-2::width]
    pcm[1::2]=samples[width-1::width]
    result=io.BytesIO()
    with wave.open(result,'wb') as out:
        out.setparams((channels,2,rate,0,'NONE','not compressed'))
        out.writeframes(pcm)
    return result.getvalue()


def _shape(path,extension,data):
    """Read channel/rate metadata only. Godot already validated decoding and length."""
    if extension=='.ogg':
        check(data.startswith(b'OggS\x00') and len(data)>=27,'AUDIO_FORMAT',path,'expected an Ogg page')
        start=27+data[26]
        packet=data[start:start+16]
        check(len(packet)==16 and packet.startswith(b'\x01vorbis') and packet[11] in (1,2),
              'AUDIO_FORMAT',path,'expected mono/stereo Vorbis')
        return int.from_bytes(packet[12:16],'little'),packet[11]
    start=0
    if data.startswith(b'ID3'):
        check(len(data)>=10 and all(b<128 for b in data[6:10]),'AUDIO_FORMAT',path,'invalid ID3 header')
        start=10+sum(v<<shift for v,shift in zip(data[6:10],(21,14,7,0)))
    for i in range(start,min(start+4096,len(data)-3)):
        if data[i]!=255 or data[i+1]&0xe6!=0xe2:
            continue
        version=(data[i+1]>>3)&3
        rate=(data[i+2]>>2)&3
        if version==1 or rate==3 or data[i+2]>>4==15:
            continue
        hz=(44100,48000,32000)[rate]//(1 if version==3 else 2 if version==2 else 4)
        return hz,1 if data[i+3]>>6==3 else 2
    check(False,'AUDIO_FORMAT',path,'expected MPEG Layer III')


def prepare(project,raw,reg):
    files={}
    for path,spec in raw.get('catalog',{}).items():
        ext=_EXTENSIONS.get(spec['kind'])
        if not ext:
            continue
        if 'embedded' in spec:
            data=_embedded(path,ext,spec)
        else:
            src=(project/path.removeprefix('res://')).resolve()
            check(path.startswith('res://') and src.is_relative_to(project.resolve()) and
                  src.is_file() and src.suffix.lower()==ext,'AUDIO_PATH',path,ext)
            data=src.read_bytes()
        if ext!='.wav':
            rate,channels=_shape(path,ext,data)
            check(rate>0 and math.isfinite(spec['duration']) and spec['duration']>0,
                  'AUDIO_FORMAT',path,'invalid audio timing')
            spec.update(rate=rate,stereo=channels==2,frames=round(rate*spec['duration']),
                        asset='assets/'+sha(data)+ext)
            files[spec['asset']]=data
            continue
        try:
            with wave.open(io.BytesIO(data),'rb') as wav:
                channels,width,rate,frames,codec,_=wav.getparams()
                check(codec=='NONE' and channels in (1,2) and width in (1,2,3,4) and
                      rate>0 and frames>0,'AUDIO_FORMAT',path,'expected mono/stereo integer PCM WAV')
                samples=wav.readframes(frames)
                check(len(samples)==channels*width*frames,'AUDIO_DATA',path,'truncated WAV')
        except (EOFError,wave.Error,ValueError) as error:
            check(False,'AUDIO_FORMAT',path,'unreadable PCM WAV',str(error))
        check(spec['rate']==rate and spec['stereo']==(channels==2) and
              math.isclose(spec['duration'],frames/rate,rel_tol=1e-6,abs_tol=1e-7),
              'AUDIO_IMPORT',path,'imported audio differs from source')
        spec['frames']=frames
        if width>2:
            spec['source']={'bytes':len(data),'sha256':sha(data),'pcm_bits':width*8}
            data=_pcm16(samples,width,channels,rate)
            if reg is not None:
                reg.feature('audio_pcm16',path)
        spec['asset']='assets/'+sha(data)+'.wav'
        files[spec['asset']]=data
    return files


def validate(path,spec,raw,reg):
    if spec['kind'] in AUDIO_EFFECT_TYPES:
        check(not spec['dependencies'] and spec.get('effect',{}).get('kind')==spec['kind'],
              'AUDIO_BUS_EFFECT',path,'unexpected effect resource')
        _effect(spec['effect'],path,reg)
        return
    if spec['kind']=='AudioBusLayout':
        check(not spec['dependencies'],'AUDIO_BUS',path,'unexpected dependency')
        spec['buses']=bus_layout(spec['buses'],path,reg)
        return
    check(math.isfinite(spec['panning']) and spec['panning']>=0,
          'AUDIO_PAN',path,'audio/general/2d_panning_strength')
    kind=spec['kind']
    if kind=='AudioStreamGenerator':
        mode,rate,seconds=spec.get('mode'),spec.get('rate'),spec.get('seconds')
        check(not spec['dependencies'] and type(mode) is int and mode in (0,1,2)
              and type(rate) in (int,float) and 0<rate<=384000
              and type(seconds) in (int,float) and 0<=seconds<=60
              and (mode!=2 or rate*seconds<4194304),
              'AUDIO_GENERATOR',path,'invalid rate, duration or capacity')
        return
    if kind=='AudioStreamPolyphonic':
        check(not spec['dependencies'] and type(spec.get('polyphony')) is int and 0<=spec['polyphony']<=128,
              'AUDIO_POLYPHONY',path,'expected 0 to 128 voices')
        return
    if kind in ('AudioStreamRandomizer','AudioStreamSynchronized','AudioStreamPlaylist'):
        randomizer=kind=='AudioStreamRandomizer'
        playlist=kind=='AudioStreamPlaylist'
        if playlist:
            check(type(spec.get('loop')) is bool and type(spec.get('shuffle')) is bool and
                  type(spec.get('fade')) in (int,float) and math.isfinite(spec['fade']),
                  'AUDIO_PLAYLIST',path,'invalid playback flags or fade')
        if randomizer:
            check(type(spec.get('mode')) is int and spec['mode'] in (0,1,2)
                  and all(type(spec.get(k)) in (int,float) and math.isfinite(spec[k]) for k in ('pitch','volume'))
                  and spec['pitch']>0 and spec['volume']>=0,
                  'AUDIO_RANDOMIZER',path,'invalid mode or random range')
        limit=65536 if randomizer else 64 if playlist else 32
        check(isinstance(spec.get('streams'),list) and len(spec['streams'])<=limit,
              'AUDIO_GROUP',path,'invalid stream count')
        used=set()
        key='weight' if randomizer else 'db'
        for i,entry in enumerate(spec['streams']):
            loc=path+'#'+str(i)
            check(isinstance(entry,dict) and set(entry)==({'path'} if playlist else {'path',key}),
                  'AUDIO_GROUP',loc,'invalid layer')
            if not playlist:
                value=entry[key]
                check((not randomizer and value is None) or type(value) in (int,float) and math.isfinite(value),
                      'AUDIO_GROUP',loc,key)
            child=entry['path']
            if child is None:continue
            check(isinstance(child,str) and child in spec['dependencies']
                  and raw['catalog'].get(child,{}).get('kind') in AUDIO_TYPES,'AUDIO_GROUP',loc,'invalid dependency')
            used.add(child)
        check(used==set(spec['dependencies']),'AUDIO_GROUP',path,'unused dependency')
        return
    if spec['kind']=='AudioStreamInteractive':
        clips=spec['clips']
        check(0<=spec['initial']<len(clips)<=63,'AUDIO_CLIP',path,'invalid initial clip')
        for clip in clips:
            check(clip['path'] in spec['dependencies'] and
                  raw['catalog'][clip['path']]['kind'] in _EXTENSIONS and
                  clip['advance'] in (0,1,2) and (clip['advance']!=1 or 0<=clip['next']<len(clips)),
                  'AUDIO_CLIP',path,clip['name'])
        for t in spec['transitions']:
            check(-1<=t['from']<len(clips) and -1<=t['to']<len(clips) and
                  0<=t['when']<4 and 0<=t['seek']<3 and 0<=t['fade']<5 and
                  math.isfinite(t['beats']) and t['beats']>=0,
                  'AUDIO_TRANSITION',path,str(t))
        return
    if spec['kind']!='AudioStreamWAV':
        check(not spec['dependencies'] and spec['asset'].endswith(_EXTENSIONS[spec['kind']]),
              'AUDIO_ASSET',path,'external compressed stream')
        check(math.isfinite(spec['bpm']) and spec['bpm']>=0 and spec['beats']>=0 and spec['bar']>=0,
              'AUDIO_TIMING',path,'invalid tempo')
        check(not spec['loop'] or (0<=spec['offset']<spec['duration'] and not(spec['bpm'] and spec['beats'])),
              'AUDIO_LOOP',path,'invalid offset or beat-trimmed loop')
        return
    check(not spec['dependencies'] and spec.get('asset','').endswith('.wav'),
          'AUDIO_ASSET',path,'external WAV')
    check(spec['format'] in (0,1,3),'AUDIO_FORMAT',path,'unsupported Godot WAV encoding')
    check(spec['loop']==0 or (spec['loop']==1 and spec['begin']==0 and
          spec['end'] in (spec['frames'],spec['frames']-1)),
          'AUDIO_LOOP',path,'only disabled or whole-clip forward loops')


def _effect(effect,where,reg):
    check(isinstance(effect,dict),'AUDIO_BUS_EFFECT',where,'expected an effect')
    kind=effect.get('kind')
    check(kind in AUDIO_EFFECT_TYPES,'AUDIO_BUS_EFFECT',where,str(kind),'unsupported stereo bus effect')
    if reg is not None:reg.use(kind,where)
    path=effect.get('path','')
    check(isinstance(path,str) and (not path or path.startswith('res://')),
          'AUDIO_BUS_EFFECT',where,'invalid effect path')
    props=effect.get('properties')
    keys={'AudioEffectAmplify':{'volume_db'},'AudioEffectPanner':{'pan'},
          'AudioEffectReverb':{'predelay_msec','predelay_feedback','room_size','damping','spread','hipass','dry','wet'},
          'AudioEffectSpectrumAnalyzer':{'buffer_length','fft_size'},'AudioEffectCapture':{'buffer_length'}}.get(
        kind,{'cutoff_hz','resonance','gain','db'})
    check(isinstance(props,dict) and set(props)==keys and
          all((key=='volume_db' and value is None) or type(value) in (int,float) and math.isfinite(value)
              for key,value in props.items()),'AUDIO_BUS_EFFECT',where,'invalid '+kind+' properties')
    if 'fft_size' in keys:
        check(type(props['fft_size']) is int and 0<=props['fft_size']<5,
              'AUDIO_BUS_EFFECT',where,'invalid spectrum size')
    if kind=='AudioEffectCapture':
        check(props['buffer_length']>0,'AUDIO_BUS_EFFECT',where,'invalid capture length')
    if 'db' in keys:
        check(type(props['db']) is int and 0<=props['db']<=3 and props['cutoff_hz']>=1,
              'AUDIO_BUS_EFFECT',where,'invalid filter stage count or cutoff')


def bus_layout(rows,where,reg=None):
    check(isinstance(rows,list) and 1<=len(rows)<=255,'AUDIO_BUS',where,'invalid bus count')
    linked=[]
    names=set()
    for i,bus in enumerate(rows):
        loc=where+'#'+str(i)
        check(isinstance(bus,dict),'AUDIO_BUS',loc,'expected bus')
        name=bus.get('name')
        check(isinstance(name,str) and name not in names and (i!=0 or name=='Master'),
              'AUDIO_BUS',loc,'invalid or duplicate bus name')
        names.add(name)
        effects=bus.get('effects')
        if effects!=0:
            check(isinstance(effects,list),'AUDIO_BUS_EFFECT',loc,name,'invalid effect table')
            for j,slot in enumerate(effects):
                check(isinstance(slot,dict) and type(slot.get('enabled')) is bool,
                      'AUDIO_BUS_EFFECT',loc,name,'invalid effect slot')
                _effect(slot.get('effect'),loc+'/'+str(j),reg)
        db=bus.get('db')
        check((db is None or type(db) in (int,float) and math.isfinite(db))
              and isinstance(bus.get('send'),str)
              and all(type(bus.get(k)) is bool for k in ('mute','solo','bypass')),
              'AUDIO_BUS',loc,'invalid bus properties')
        spec={'name':name}
        if effects:spec['effects']=effects
        if db!=0:spec['db']=db
        spec.update((key,bus[key]) for key in ('send','mute','solo','bypass') if bus[key])
        linked.append(spec)
    return linked


def validate_node(node,raw):
    where=node['source']
    props=dict(node['props'])
    ref=props.get('stream')
    if ref is not None:
        check(isinstance(ref,dict) and ref.get('k') in AUDIO_TYPES and
              raw.get('catalog',{}).get(ref.get('path'),{}).get('kind')==ref['k'],
              'AUDIO_STREAM',where,'stream')
    for key in ('autoplay','stream_paused','playing'):
        check(key not in props or type(props[key]) is bool,'AUDIO_VALUE',where,key)
    check(not props.get('playing'),'AUDIO_PLAYER',where,'playing','use autoplay for initial playback')
    bus=props.get('bus','Master')
    check(bus=='Master' or any(isinstance(row,dict) and row.get('name')==bus for row in raw.get('audioBuses',())),
          'AUDIO_BUS',where,str(bus),'bus not found in the default layout')
    check(type(props.get('max_polyphony',1)) is int and props.get('max_polyphony',1)>0,
          'AUDIO_VALUE',where,'max_polyphony')
    for key in ('mix_target','playback_type'):
        check(type(props.get(key,0)) is int and props.get(key,0) in (0,1,2),'AUDIO_VALUE',where,key)
    for key in ('volume_db','volume_linear','pitch_scale','max_distance','attenuation','panning_strength'):
        if key not in props:
            continue
        value=props[key]
        valid=type(value) in (int,float) and math.isfinite(value)
        if valid and key in ('pitch_scale','max_distance'):
            valid=value>0
        if valid and key in ('volume_linear','attenuation','panning_strength'):
            valid=value>=0
        check(valid,'AUDIO_VALUE',where,key)


def factory(path,spec,imp,q):
    if spec['kind'] in AUDIO_EFFECT_TYPES:
        return 'scriptAudio._effectResource('+q(spec['effect'])+')'
    if spec['kind']=='AudioBusLayout':
        rack=',scriptAudio._rack' if any(bus.get('effects') for bus in spec['buses']) else ''
        return 'new '+imp('AudioBusLayout')+'('+q(spec['buses'])+','+q(path)+rack+')'
    kind=spec['kind']
    if kind=='AudioStreamGenerator':
        config={k:spec[k] for k in ('mode','rate','seconds','panning')}
        return 'new '+imp(kind)+'('+q(config)+','+q(path)+',audioSource)'
    if kind=='AudioStreamPolyphonic':
        return 'new '+imp(kind)+'('+q(spec['polyphony'])+','+q(path)+','+q(spec['panning'])+')'
    if kind=='AudioStreamPlaylist':
        config={k:spec[k] for k in ('loop','shuffle','fade','panning')}
        children=','.join('resources.load('+q(item['path'])+')' if item['path'] else 'null'
                          for item in spec['streams'])
        return 'new '+imp(kind)+'('+q(config)+',['+children+'],'+q(path)+',random,audioSource)'
    if kind in ('AudioStreamRandomizer','AudioStreamSynchronized'):
        key='weight' if kind=='AudioStreamRandomizer' else 'db'
        entries=[]
        for item in spec['streams']:
            child='resources.load('+q(item['path'])+')' if item['path'] else 'null'
            value=q(item[key]) if item[key] is not None else '-Infinity'
            entries.append('{stream:'+child+','+key+':'+value+'}')
        args='['+','.join(entries)+'],'+q(path)
        if kind=='AudioStreamRandomizer':
            config={k:spec[k] for k in ('mode','pitch','volume','panning')}
            return 'new '+imp(kind)+'('+q(config)+','+args+',random)'
        return 'new '+imp(kind)+'('+args+','+q(spec['panning'])+')'
    if spec['kind']=='AudioStreamInteractive':
        clips=','.join('{...'+q({k:v for k,v in c.items() if k!='path'})+
                       ',stream:resources.load('+q(c['path'])+')}' for c in spec['clips'])
        info={k:spec[k] for k in ('initial','panning','transitions')}
        return 'new '+imp(spec['kind'])+'('+q(info)+',['+clips+'],'+q(path)+')'
    if spec['kind']!='AudioStreamWAV':
        values={k:spec[k] for k in ('asset','duration','rate','loop','offset','bpm','beats','bar','panning')}
        return 'new '+imp(spec['kind'])+'('+q(values)+','+q(path)+',audioSource)'
    values={k:spec[k] for k in ('asset','duration','rate','stereo','format','loop','begin','end','panning')}
    return 'new '+imp('AudioStreamWAV')+'('+q(values)+','+q(path)+',audioSource)'
