"""Compare effect slots, resource identity and switching layouts to Godot 4.8."""
import argparse
from copy import deepcopy
import subprocess
from tempfile import TemporaryDirectory

from p5_shared import HOME, TESTS, Path, build_payload, compile_case, compare, link, oracle, read, replay
from source import Unsupported
from web_audio_streams import PROJECT, pulse

LAYOUT="""[gd_resource type="AudioBusLayout" format=3]
[ext_resource type="AudioEffect" path="res://pan.tres" id="Pan"]
[sub_resource type="AudioEffectAmplify" id="Amp"]
volume_db = -6.0206
[sub_resource type="AudioEffectLowPassFilter" id="Filter"]
cutoff_hz = 2000.0
resonance = 0.5
db = 1
[resource]
bus/1/name = &"FX"
bus/1/send = &"Master"
bus/1/effect/0/effect = SubResource("Amp")
bus/1/effect/0/enabled = true
bus/1/effect/1/effect = ExtResource("Pan")
bus/1/effect/1/enabled = true
bus/1/effect/2/effect = SubResource("Filter")
bus/1/effect/2/enabled = false
"""
SCENE="""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[ext_resource type="AudioStream" path="res://oneshot.wav" id="2"]
[sub_resource type="AudioStreamGenerator" id="Pulse"]
mix_rate_mode = 0
buffer_length = 0.05
[node name="Root" type="Node"]
script = ExtResource("1")
[node name="Generated" type="AudioStreamPlayer" parent="."]
stream = SubResource("Pulse")
bus = &"FX"
[node name="Decoded" type="AudioStreamPlayer" parent="."]
stream = ExtResource("2")
bus = &"FX"
"""
SCRIPT="""extends Node
const PAN = preload("res://pan.tres")
const OTHER = preload("res://alternate.tres")

func state() -> Array:
    var rows := [AudioServer.is_bus_bypassing_effects(1),AudioServer.get_bus_effect_count(1)]
    for i in range(AudioServer.get_bus_effect_count(1)):
        var fx := AudioServer.get_bus_effect(1,i)
        rows.append(AudioServer.is_bus_effect_enabled(1,i))
        if fx is AudioEffectAmplify:
            var amp := fx as AudioEffectAmplify
            rows.append(["amp",amp.volume_db,amp.volume_linear])
        elif fx is AudioEffectPanner:
            var pan := fx as AudioEffectPanner
            rows.append(["pan",pan.pan,pan==PAN])
        elif fx is AudioEffectFilter:
            var band := fx as AudioEffectFilter
            rows.append(["filter",band.cutoff_hz,band.resonance,band.gain,band.db])
    return rows

func probe() -> Array:
    var previous := AudioServer.generate_bus_layout()
    var result := [state()]
    var amp := AudioServer.get_bus_effect(1,0) as AudioEffectAmplify
    amp.set_volume_linear(0.25)
    var p := AudioEffectPanner.new()
    p.set_pan(-0.75)
    AudioServer.add_bus_effect(1,p,1)
    AudioServer.set_bus_effect_enabled(1,3,true)
    AudioServer.set_bus_bypass_effects(1,true)
    result.append(state())
    AudioServer.swap_bus_effects(1,0,3)
    AudioServer.remove_bus_effect(1,2)
    var high := AudioEffectHighPassFilter.new()
    high.set_cutoff(320.0)
    high.set_resonance(0.875)
    high.set_db(AudioEffectFilter.FILTER_18DB)
    AudioServer.add_bus_effect(1,high)
    result.append(state())
    AudioServer.set_bus_layout(OTHER)
    result.append(state())
    PAN.set_pan(0.25)
    AudioServer.set_bus_layout(previous)
    result.append(state())
    return result

func fire():
    var player: AudioStreamPlayer = $Generated
    player.play()
    var p := player.get_stream_playback() as AudioStreamGeneratorPlayback
    var signal_data := PackedVector2Array()
    signal_data.resize(512)
    signal_data.fill(Vector2.ZERO)
    signal_data[0] = Vector2(0.5,-0.25)
    p.push_buffer(signal_data)
"""
ORACLE="""extends SceneTree
func _initialize():
    var scene = load("res://view.tscn").instantiate()
    var rows = scene.probe()
    scene.free()
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""


def run(work,chrome):
    project=work/'project'
    project.mkdir()
    settings=PROJECT+'\n[audio]\nbuses/default_bus_layout="res://mix.tres"\n'
    for name,body in [('project.godot',settings),('view.tscn',SCENE),('view.gd',SCRIPT),
                     ('mix.tres',LAYOUT),('alternate.tres',LAYOUT.replace('-6.0206','-9.0')),
                     ('pan.tres','[gd_resource type="AudioEffectPanner" format=3]\n[resource]\npan = 0.5\n')]:
        (project/name).write_text(body,'utf8')
    pulse(project/'oneshot.wav',4410,16384)
    module,ir,raw,events=compile_case(project,work/'module')
    assert {'audio_server','audio_effects','audio_generator','audio_layout'}<={f['id'] for f in ir['features']}
    expected=oracle(project,ORACLE)
    actual=replay(module,"""
const {strict:assert}=await import('node:assert')
const first=pkg.entryNode(pkg.createGame().tree.root)
const before=first.state()
const rows=first.probe()
assert.deepEqual(pkg.entryNode(pkg.createGame().tree.root).state(),before)
console.log(JSON.stringify(rows))
""")
    compare(actual,expected,tolerance=2e-6)
    # A default or preloaded layout is validated before script diagnostics.
    try:
        link(project,raw,events,['audio_effects'])
    except Unsupported as error:
        assert error.issue['code']=='MODULE_DISABLED' and error.issue['feature']=='audio_effects',error.issue
    else:
        raise AssertionError('a disabled audio effect was retained')
    for bad_effect in [dict(kind='AudioEffectReverb',properties={}),dict(kind='AudioEffectPanner',properties={}),
                       dict(kind='AudioEffectLowPassFilter',properties=dict(db=9,resonance=.5,gain=1,cutoff_hz=2000))]:
        bad=deepcopy(raw)
        bad['audioBuses'][1]['effects'][0]['effect']=bad_effect
        try:
            link(project,bad,events)
        except Unsupported as error:
            assert error.issue['code']=='AUDIO_BUS_EFFECT',error.issue
        else:
            raise AssertionError(bad_effect)
    if chrome:
        # Check host selection in the production bundle as well as rendering
        # sample values with the offline context.
        browser=work/'browser'
        browser.mkdir()
        files={spec['asset']:(module.parent/spec['asset']).read_bytes()
               for spec in ir['catalog'].values() if 'asset' in spec}
        build_payload(browser,'browser',ir,files)
        modules=read(browser/'report/modules.json')
        assert {'hosts/audio-effects.mjs','hosts/audio-pcm.mjs','dist/audio-effects.js'}<=modules.keys(),modules
        assert 'dist/audio-mix.js' not in modules,modules
        subprocess.run(['node',TESTS/'web-audio-effects-browser.cjs',module],cwd=HOME,check=True,timeout=75)
    print('PASS native AudioServer insert, remove, swap, bypass, effect properties, snapshot identity and validation')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-audio-effects-',dir=base) as temp:
        run(Path(temp),parser.parse_args().chrome)
