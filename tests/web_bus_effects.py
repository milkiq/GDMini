"""Compare Godot 4.8 stereo effect resources and slot lifetimes with exported games."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile

from p5_shared import HOME, compare, oracle, replay
from cli import project_build
from source import toolcheck

PROJECT = """config_version=5
[application]
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[display]
window/size/viewport_width=160
window/size/viewport_height=96
[rendering]
renderer/rendering_method="gl_compatibility"
"""

SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[sub_resource type="AudioStreamGenerator" id="Impulse"]
mix_rate_mode = 0
buffer_length = 0.2
[node name="Probe" type="Node"]
script = ExtResource("1")
[node name="Player" type="AudioStreamPlayer" parent="."]
stream = SubResource("Impulse")
"""

LAYOUT = """[gd_resource type="AudioBusLayout" format=3]
[ext_resource type="AudioEffectReverb" path="res://room.tres" id="1"]
[sub_resource type="AudioEffectSpectrumAnalyzer" id="Meter"]
fft_size = 0
buffer_length = 0.75
[sub_resource type="AudioEffectCapture" id="Capture"]
buffer_length = 0.1
[resource]
bus/1/name = &"FX"
bus/1/send = &"Master"
bus/1/effect/0/effect = SubResource("Meter")
bus/1/effect/0/enabled = true
bus/1/effect/1/effect = SubResource("Capture")
bus/1/effect/1/enabled = true
bus/1/effect/2/effect = ExtResource("1")
bus/1/effect/2/enabled = true
"""

ROOM = """[gd_resource type="AudioEffectReverb" format=3]
[resource]
predelay_msec = 125.0
predelay_feedback = 0.25
room_size = 0.625
damping = 0.375
spread = 0.75
hipass = 0.125
dry = 0.75
wet = 0.625
"""

SCRIPT = """extends Node
const LAYOUT = preload("res://layout.tres")
const ROOM = preload("res://room.tres")

func parameters(fx: AudioEffectReverb) -> Array:
    return [fx.predelay_msec, fx.predelay_feedback, fx.room_size, fx.damping, fx.spread, fx.hipass, fx.dry, fx.wet]

func setup():
    AudioServer.set_bus_layout(LAYOUT)

func exercise() -> Array:
    var old := AudioServer.generate_bus_layout()
    setup()
    var meter := AudioServer.get_bus_effect(1, 0) as AudioEffectSpectrumAnalyzer
    var capture := AudioServer.get_bus_effect(1, 1) as AudioEffectCapture
    var room := AudioServer.get_bus_effect(1, 2) as AudioEffectReverb
    var instance := AudioServer.get_bus_effect_instance(1, 0) as AudioEffectSpectrumAnalyzerInstance
    var fresh := AudioEffectSpectrumAnalyzer.new()
    var rows := [[AudioServer.get_bus_effect_count(1), room == ROOM, parameters(room)]]
    rows.append(parameters(AudioEffectReverb.new()))
    rows.append([meter.fft_size, meter.buffer_length, fresh.get_fft_size(), fresh.get_buffer_length()])
    rows.append([instance is AudioEffectSpectrumAnalyzerInstance, AudioServer.get_bus_effect_instance(1, 0, 0) == instance])
    var silent := instance.get_magnitude_for_frequency_range(0, 2000)
    var other := instance.get_magnitude_for_frequency_range(900, 400, AudioEffectSpectrumAnalyzerInstance.MAGNITUDE_AVERAGE)
    rows.append([silent.x, silent.y, other.x, other.y])
    room.set_predelay_feedback(1.2)
    room.set_predelay_msec(20)
    room.set_hpf(0.5)
    room.set_dry(1.25)
    room.set_wet(0)
    room.set_room_size(0.5)
    room.set_damping(0.25)
    room.set_spread(0.875)
    rows.append(parameters(room))
    rows.append([room.get_predelay_feedback(), room.get_hpf(), room.get_room_size(), room.get_dry(), room.get_wet()])
    capture.clear_buffer()
    rows.append([capture.buffer_length, capture.get_buffer_length_frames(), capture.can_get_buffer(0),
        capture.can_get_buffer(1000000), capture.get_buffer(0).size()])
    capture.set_buffer_length(0.5)
    rows.append([capture.get_buffer_length(), capture.get_buffer_length_frames(), AudioEffectCapture.new().buffer_length])
    meter.set_fft_size(AudioEffectSpectrumAnalyzer.FFT_SIZE_512)
    meter.set_buffer_length(1.5)
    AudioServer.set_bus_effect_enabled(1, 0, false)
    rows.append([meter.get_fft_size(), meter.buffer_length, instance == AudioServer.get_bus_effect_instance(1, 0)])
    AudioServer.set_bus_effect_enabled(1, 0, true)
    AudioServer.add_bus_effect(1, fresh)
    rows.append([instance == AudioServer.get_bus_effect_instance(1, 0), AudioServer.get_bus_effect_count(1)])
    instance = AudioServer.get_bus_effect_instance(1, 0) as AudioEffectSpectrumAnalyzerInstance
    AudioServer.swap_bus_effects(1, 1, 2)
    rows.append([instance == AudioServer.get_bus_effect_instance(1, 0), AudioServer.get_bus_effect(1, 2) == capture])
    AudioServer.set_bus_layout(old)
    return rows
"""

PROBE = """extends SceneTree
func _initialize():
    var root_node = load("res://main.tscn").instantiate()
    var rows = root_node.exercise()
    root_node.free()
    FileAccess.open("res://.godot/probe.json", FileAccess.WRITE).store_string(JSON.stringify(rows, "", true, true))
    quit()
"""

DRIVER = """
const {strict:assert}=await import('node:assert')
const spatial=!pkg.entryNode, snapshots=[]
const audio={sampleRate:44100,busRoutes(routes){snapshots.push(routes.map(route=>route.map(stage=>stage.kind)))}}
const game=spatial?pkg.createGame({audio}).startGame():pkg.createGame(undefined,undefined,undefined,audio)
const root=spatial?game.tree.current_scene:pkg.entryNode(game.tree.root)
const rows=root.exercise()
assert.ok(snapshots.some(routes=>routes[1]?.join()==='spectrum,capture,reverb,level,send'))
assert.deepEqual(snapshots.at(-1),[])
console.log(JSON.stringify(rows))
"""


def fixture(path):
    path.mkdir(exist_ok=True)
    for name, body in [('project.godot', PROJECT), ('main.tscn', SCENE), ('main.gd', SCRIPT),
                       ('layout.tres', LAYOUT), ('room.tres', ROOM)]:
        (path / name).write_text(body, 'utf8')


def run(work, chrome):
    project = work / 'project'
    fixture(project)
    expected = oracle(project, PROBE)
    for renderer in ('webgl2', 'webgl3d'):
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert {'audio_capture', 'audio_spectrum', 'audio_reverb', 'audio_effect_instances'} <= set(result['features']), result
        assert {'dist/audio-bus-taps.js', 'dist/audio-reverb.js'} <= set(result['modules']), result['modules']
        compare(replay(dest / 'payload/game.mjs', DRIVER), expected, renderer, tolerance=2e-6)
        print('PASS', renderer, 'effect resources, stereo slots, capture capacity and analyzer instances')
    if chrome:
        subprocess.run(['node', HOME / 'tests/web-bus-effects-browser.cjs', work / 'webgl2/payload/game.mjs'],
                       cwd=HOME, check=True, timeout=60)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chrome', action='store_true')
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=HOME / '.work', prefix='web-bus-effects-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder), parser.parse_args().chrome)
