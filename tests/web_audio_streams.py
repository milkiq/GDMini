"""Godot 4.8 dynamic audio probes, with non-musical stereo test pulses."""
from argparse import ArgumentParser
from copy import deepcopy
import struct
import subprocess
from tempfile import TemporaryDirectory
import wave

from p5_shared import HOME, TESTS, Path, build_payload, compare, compile_case, link, oracle, replay
from source import Unsupported, read

PROJECT = """config_version=5
[application]
run/main_scene="res://view.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[display]
window/size/viewport_width=160
window/size/viewport_height=96
[rendering]
renderer/rendering_method="gl_compatibility"
"""
SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[ext_resource type="AudioStream" path="res://oneshot.wav" id="2"]
[ext_resource type="AudioStream" path="res://second.wav" id="3"]
[sub_resource type="AudioStreamGenerator" id="Source"]
mix_rate_mode = 0
mix_rate = 16000.0
buffer_length = 0.025
[sub_resource type="AudioStreamPolyphonic" id="Pool"]
polyphony = 2
[sub_resource type="AudioStreamRandomizer" id="Choice"]
playback_mode = 2
random_pitch = 1.25
random_volume_offset_db = 2.0
streams_count = 3
stream_0/stream = ExtResource("2")
stream_0/weight = 2.0
stream_1/weight = 0.0
stream_2/stream = ExtResource("3")
[sub_resource type="AudioStreamSynchronized" id="Group"]
stream_count = 3
stream_0/stream = ExtResource("2")
stream_0/volume = -6.0
stream_2/stream = ExtResource("3")
stream_2/volume = -12.0
[node name="Probe" type="Node"]
script = ExtResource("1")
[node name="Live" type="AudioStreamPlayer" parent="."]
stream = SubResource("Source")
mix_target = 2
playback_type = 1
[node name="Pool" type="AudioStreamPlayer" parent="."]
stream = SubResource("Pool")
[node name="Choice" type="AudioStreamPlayer" parent="."]
stream = SubResource("Choice")
[node name="Group" type="AudioStreamPlayer" parent="."]
stream = SubResource("Group")
"""
SCRIPT = """extends Node
const FIRST = preload("res://oneshot.wav")
const SECOND = preload("res://second.wav")
const TINY = preload("res://tiny.tres")
@onready var live: AudioStreamPlayer = $Live
@onready var pool: AudioStreamPlayer = $Pool
@onready var choice: AudioStreamPlayer = $Choice
@onready var group: AudioStreamPlayer = $Group

func _ready():
    live.play()
    var out := live.get_stream_playback() as AudioStreamGeneratorPlayback
    var frames := PackedVector2Array()
    frames.resize(512)
    frames.fill(Vector2.ZERO)
    frames[0] = Vector2(0.5, -0.25)
    frames[255] = Vector2(-0.125, 0.375)
    out.push_buffer(frames)

func generator() -> Array:
    var g := AudioStreamGenerator.new()
    var result := [g.mix_rate_mode, g.mix_rate, g.buffer_length, g.get_length(),
        g.is_monophonic(), g.can_be_sampled(), g.is_meta_stream(),
        AudioServer.get_mix_rate(), AudioServer.get_speaker_mode(), AudioServer.get_input_mix_rate()]
    g.mix_rate = 256
    g.set_buffer_length(1.0)
    var small := g.instantiate_playback() as AudioStreamGeneratorPlayback
    result.append(small.get_frames_available())
    g.set_mix_rate_mode(AudioStreamGenerator.MIX_RATE_OUTPUT)
    g.buffer_length = 0.01
    var p := g.instantiate_playback() as AudioStreamGeneratorPlayback
    var frames := PackedVector2Array()
    frames.resize(240)
    for i in range(240):
        frames[i] = Vector2((i+1)/256.0, -0.125)
    result.append([p.is_playing(),p.get_frames_available(),p.push_buffer(frames),
        p.push_frame(Vector2(-0.5,0.5)),p.can_push_buffer(271),p.can_push_buffer(270)])
    frames.resize(300)
    result.append([p.push_buffer(frames),p.get_frames_available()])
    p.start(2.0)
    for count in [1,126,1,1,1,1,1,127,122,128]:
        var data := p.mix_audio(1.0, count)
        var point := data[0]
        result.append([data.size(), point.x,point.y,p.get_frames_available(),
            p.get_skips(),p.get_playback_position(),p.is_playing(),p.get_loop_count()])
    p.stop()
    p.push_frame(Vector2(0.25,0.0))
    result.append([p.is_playing(),p.get_frames_available(),p.get_skips()])
    p.clear_buffer()
    result.append([p.get_frames_available(),p.get_playback_position(),p.get_skips()])
    var faster := g.instantiate_playback() as AudioStreamGeneratorPlayback
    faster.push_frame(Vector2(0.5,0.0))
    faster.start()
    AudioServer.playback_speed_scale = 2.0
    var signal_data := faster.mix_audio(1.0,80)
    AudioServer.playback_speed_scale = 1.0
    result.append([signal_data[65].x,faster.get_frames_available(),faster.get_skips()])
    faster.stop()
    return result

func poly() -> Array:
    var poly_stream := pool.stream as AudioStreamPolyphonic
    var pb := poly_stream.instantiate_playback() as AudioStreamPlaybackPolyphonic
    var gen := AudioStreamGenerator.new()
    pb.start()
    var a := pb.play_stream(gen)
    var b := pb.play_stream(gen,0.0,-6.0,1.5,AudioServer.PLAYBACK_TYPE_STREAM,&"Master")
    var many := pb.play_stream(gen)
    var result := [poly_stream.is_meta_stream(),poly_stream.get_polyphony(),pb.is_playing(),
        a,b,many,many==AudioStreamPlaybackPolyphonic.INVALID_ID,pb.is_stream_playing(a)]
    pb.set_stream_volume(b,-3.0)
    pb.set_stream_pitch_scale(b,0.5)
    pb.stop_stream(a)
    result.append([pb.is_stream_playing(a),pb.play_stream(gen)])
    var mixed := pb.mix_audio(1.0,128)
    var c := pb.play_stream(gen)
    pb.stop_stream(a)
    result.append([mixed.size(),c,pb.is_stream_playing(a),pb.is_stream_playing(b),pb.is_stream_playing(c)])
    pb.stop_stream(b)
    pb.stop_stream(c)
    pb.mix_audio(1.0,128)
    pb.stop()
    result.append([pb.is_playing(),pb.is_stream_playing(b),pb.is_stream_playing(c)])
    return result

func selections() -> Array:
    var r := choice.stream as AudioStreamRandomizer
    var s := group.stream as AudioStreamSynchronized
    var g := live.stream as AudioStreamGenerator
    var result := [r.streams_count,r.playback_mode,r.random_pitch,r.random_volume_offset_db,
        r.get_stream_probability_weight(0),r.get_stream(0)==FIRST,r.get_stream(1)==null,r.get_length(),
        s.stream_count,s.get_length(),s.is_monophonic(),s.get_sync_stream(2)==SECOND,s.get_sync_stream_volume(2),
        g.mix_rate_mode,g.get_mix_rate(),g.buffer_length,live.mix_target,live.playback_type]
    seed(813)
    for i in range(4):
        var first := r.instantiate_playback()
        result.append(r.get_length())
    var bag := AudioStreamRandomizer.new()
    bag.add_stream(-1,FIRST,4.0)
    bag.add_stream(-1,SECOND)
    bag.add_stream(1,null)
    bag.move_stream(0,3)
    bag.random_pitch_semitones = 7.5
    bag.random_volume_offset_db = -1.0
    result.append([bag.get_streams_count(),bag.get_stream(2)==FIRST,bag.get_stream_probability_weight(2),
        bag.random_pitch,bag.get_random_pitch_semitones(),bag.get_random_volume_offset_db()])
    bag.remove_stream(0)
    bag.set_stream_probability_weight(1,2.5)
    for i in range(6):
        var draw := bag.instantiate_playback()
        result.append(bag.get_length())
    bag.playback_mode = AudioStreamRandomizer.PLAYBACK_RANDOM
    for i in range(10):
        var draw := bag.instantiate_playback()
        draw.start()
        draw.stop()
        result.append(bag.get_length())
    result.append(randf())
    var empty := AudioStreamRandomizer.new().instantiate_playback()
    empty.start()
    var silent := empty.mix_audio(1.0,4)
    result.append([empty.is_playing(),silent.size(),silent[3].x])
    return result

func play_slot() -> int:
    pool.play()
    var pb := pool.get_stream_playback() as AudioStreamPlaybackPolyphonic
    return pb.play_stream(FIRST,0.0,-6.0,1.0)

func play_choice():
    choice.play()

func play_group():
    group.play()

func read_tail() -> Array:
    var playback := TINY.instantiate_playback()
    playback.start()
    var result := [playback.is_playing(),playback.get_playback_position()]
    for count in [1,3,120,4,128]:
        var data := playback.mix_audio(1.0,count)
        result.append(data.size())
        if data.size() > 1:
            result.append(data[1].x)
    return result
"""
ORACLE = """extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var view = load("res://view.tscn").instantiate()
    root.add_child(view)
    var rows = [view.generator(),view.poly(),view.selections(),view.read_tail()]
    var playback = weakref(view.live.get_stream_playback())
    view.live.stop()
    view.queue_free()
    # The dummy driver releases a stopped generator on a later audio mix.
    await process_frame
    var deadline = Time.get_ticks_msec() + 5000
    while playback.get_ref() != null:
        if Time.get_ticks_msec() >= deadline:
            push_error("Generator playback still alive after stop")
            quit(1)
            return
        await process_frame
    FileAccess.open("res://.godot/probe.json", FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
REPLAY = """
const {strict:assert}=await import('node:assert')
const voices=[],queued=[]
const audio={sampleRate:44100,stream(options){
  return {enqueue(...args){queued.push(args)},mix(){},position(){return 0},setPaused(){},stop(){}}
},play(asset,options,ended){
  const voice={asset,...options,ended,mix(gain,pan,pitch){Object.assign(this,{gain,pan,pitch})},
    position(){return this.offset},stop(){this.closed=true}}
  voices.push(voice)
  return voice
}}
const game=pkg.createGame(undefined,undefined,undefined,audio),view=pkg.entryNode(game.tree.root)
await Promise.resolve()
assert.equal(queued.length,1)
assert.deepEqual([queued[0][1],queued[0][2].length,queued[0][2][0],queued[0][3][255]],[44100,512,.5,.375])
const rows=[view.generator(),view.poly(),view.selections()]
const tiny=Float32Array.of(16384/32767,0,0,0)
audio.channels=()=>({rate:44100,left:tiny,right:tiny})
rows.push(view.read_tail())
assert.equal(view.play_slot(),1)
assert.ok(Math.abs(voices[0].gain-10**(-6/20))<1e-6)
view.play_choice()
view.play_group()
assert.equal(voices.length,4)
assert.equal(voices[0].asset,voices[1].asset)
assert.equal(voices[0].asset,voices[2].asset)
assert.notEqual(voices[2].asset,voices[3].asset)
assert.ok(voices[2].synchronized&&voices[3].synchronized)
assert.ok(Math.abs(voices[3].gain-10**(-12/20))<1e-6)
console.log(JSON.stringify(rows))
"""


def pulse(path, count, amplitude):
    with wave.open(str(path), 'wb') as wav:
        wav.setparams((1,2,44100,0,'NONE','not compressed'))
        wav.writeframes(struct.pack('<h',amplitude)+bytes(2*(count-1)))


def run(work, chrome=False, mini=False):
    project=work/'project'
    project.mkdir()
    for name,body in [('project.godot',PROJECT),('view.tscn',SCENE),('view.gd',SCRIPT)]:
        (project/name).write_text(body,'utf8')
    pulse(project/'oneshot.wav',4410,16384)
    pulse(project/'second.wav',8820,-8192)
    # Godot 4.8 imports external WAV as lossy QOA by default. An embedded
    # PCM clip lets the native and browser probes compare the same samples.
    (project/'tiny.tres').write_text("""[gd_resource type="AudioStreamWAV" format=3]
[resource]
format = 1
mix_rate = 44100
data = PackedByteArray(0, 64, 0, 0, 0, 0, 0, 0)
""",'utf8')
    module,ir,raw,events=compile_case(project,work/'module')
    ids={f['id'] for f in ir['features']}
    assert {'audio_playback','audio_mix','audio_generator','audio_polyphonic','audio_randomizer',
            'audio_synchronized','audio_server'}<=ids,ids
    assert not ids.intersection({'interactive_music','compressed_audio','audio_effects'}),ids
    assert 'dist/audio-effects.js' not in read(module.parent.parent/'report/modules.json')
    expected=oracle(project,ORACLE)
    actual=replay(module,REPLAY)
    compare(actual,expected,tolerance=2e-6)
    for kind,changes,code in [('AudioStreamGenerator',dict(seconds=-1),'AUDIO_GENERATOR'),
                              ('AudioStreamPolyphonic',dict(polyphony=129),'AUDIO_POLYPHONY'),
                              ('AudioStreamRandomizer',dict(mode=7),'AUDIO_RANDOMIZER'),
                              ('AudioStreamSynchronized',dict(streams=[{'path':'res://missing.wav','db':0}]),'AUDIO_GROUP')]:
        bad=deepcopy(raw)
        next(s for s in bad['catalog'].values() if s['kind']==kind).update(changes)
        try:
            link(project,bad,events)
        except Unsupported as error:
            assert error.issue['code']==code,error.issue
        else:
            raise AssertionError('unexpectedly allowed '+kind)
    if chrome:
        subprocess.run(['node',TESTS/'web-audio-streams-browser.cjs',module],cwd=HOME,check=True,timeout=70)
    standalone(work,mini)
    print('PASS Godot generator, manual mix, polyphonic IDs, seeded selection, synchronized resources and host replay')


def standalone(work, mini):
    project=work/'standalone'
    project.mkdir()
    (project/'project.godot').write_text(PROJECT,'utf8')
    (project/'view.tscn').write_text("""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[node name="Root" type="Node"]
script = ExtResource("1")
""",'utf8')
    (project/'view.gd').write_text("""extends Node
func _ready():
    var speaker := AudioStreamPlayer.new()
    var generator := AudioStreamGenerator.new()
    generator.mix_rate = 24000
    generator.buffer_length = 0.05
    speaker.stream = generator
    add_child(speaker)
    speaker.play()
    var output := speaker.get_stream_playback() as AudioStreamGeneratorPlayback
    output.push_frame(Vector2(0.25,-0.5))
    for i in range(255):
        output.push_frame(Vector2.ZERO)
""",'utf8')
    module,ir,raw,events=compile_case(project,work/'standalone-module')
    assert not ir.get('catalog')
    ids={f['id'] for f in ir['features']}
    assert 'audio_generator' in ids and not ids.intersection({'audio_mix','audio_randomizer','audio_server'}),ids
    modules=read(module.parent.parent/'report/modules.json')
    assert not {'dist/audio-mix.js','dist/audio-streams.js','dist/interactive-music.js',
                'dist/audio-effects.js','dist/audio-server.js'}.intersection(modules),modules
    _,_,issues=link(project,raw,events,['audio_generator'])
    assert any(issue['code']=='MODULE_DISABLED' for issue in issues),issues
    if mini:
        for target in ('douyin','wechat','taptap'):
            out=work/target
            out.mkdir()
            build_payload(out,target,ir,{})
            modules=read(out/'report/modules.json')
            assert 'hosts/audio-pcm.mjs' in modules and 'hosts/audio-effects.mjs' not in modules,modules
            subprocess.run(['node',TESTS/'web-audio-streams-mini.mjs',out/'payload/game.js',target],
                           cwd=HOME,check=True,timeout=30)


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--chrome',action='store_true')
    parser.add_argument('--mini',action='store_true')
    options=parser.parse_args()
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-audio-streams-',dir=base) as temp:
        run(Path(temp),options.chrome,options.mini or options.chrome)
