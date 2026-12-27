"""Compare project audio buses to stock 4.8, including a real imported WAV."""
import argparse
from copy import deepcopy
import shutil
import subprocess
from tempfile import TemporaryDirectory

from p5_shared import HOME, TESTS, Path, compile_case, compare, link, oracle, replay
from source import Unsupported

PROJECT = """config_version=5
[application]
run/main_scene="res://view.tscn"
[audio]
buses/default_bus_layout="res://mix.tres"
"""
LAYOUT = """[gd_resource type="AudioBusLayout" format=3]
[resource]
bus/0/volume_db = -3.0
bus/1/name = &"Effects"
bus/1/volume_db = -6.0
bus/1/send = &"Master"
bus/2/name = &"Menu"
bus/2/send = &"Effects"
bus/2/volume_db = -1.0
bus/3/name = &"Music"
bus/3/send = &"Master"
bus/3/mute = true
"""
SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[ext_resource type="AudioStream" path="res://tone.wav" id="2"]
[node name="Root" type="Node"]
script = ExtResource("1")
[node name="Voice" type="AudioStreamPlayer" parent="."]
stream = ExtResource("2")
bus = &"Menu"
volume_db = -2.0
"""
SCRIPT = """extends Node
const ALTERNATE = preload("res://alternative.tres")
var previous: AudioBusLayout

func stage(step: int):
    var index := AudioServer.get_bus_index(&"Effects")
    if step == 1:
        AudioServer.set_bus_volume_linear(index, 0.5)
        AudioServer.playback_speed_scale = 1.25
    elif step == 2:
        AudioServer.set_bus_mute(index, true)
    elif step == 3:
        AudioServer.set_bus_mute(index, false)
        AudioServer.set_bus_solo(3, true)
    elif step == 4:
        AudioServer.set_bus_solo(3, false)
        AudioServer.set_bus_send(2, &"Master")
        AudioServer.set_bus_bypass_effects(index, true)
    elif step == 5:
        AudioServer.add_bus()
        AudioServer.bus_count += 1
        AudioServer.set_bus_name(4, "Music")
    elif step == 6:
        AudioServer.move_bus(5, 1)
        AudioServer.remove_bus(5)
    elif step == 7:
        AudioServer.set_bus_volume_db(0, -9.0)
        AudioServer.set_playback_speed_scale(1.0)
    elif step == 8:
        AudioServer.set_bus_name(3, "Renamed")
    elif step == 9:
        previous = AudioServer.generate_bus_layout()
        AudioServer.set_bus_layout(ALTERNATE)
    elif step == 10:
        AudioServer.set_bus_volume_db(1, -11.0)
    elif step == 11:
        AudioServer.set_bus_layout(previous)

func to_db(value: float) -> float:
    return linear_to_db(value)

func to_linear(value: float) -> float:
    return db_to_linear(value)

func level() -> float:
    return AudioServer.get_bus_volume_db(AudioServer.get_bus_index(&"Effects"))
"""
NATIVE = """extends SceneTree
func _initialize():
    run.call_deferred()

func run():
    var scene = load("res://view.tscn").instantiate()
    root.add_child(scene)
    var events = []
    AudioServer.bus_layout_changed.connect(func(): events.append(["layout"]))
    AudioServer.bus_renamed.connect(func(i, a, b): events.append(["rename", i, a, b]))
    var rows = [[scene.to_db(0.125), scene.to_linear(-12.0), AudioServer.get_bus_index("absent")]]
    for step in range(12):
        events.clear()
        scene.stage(step)
        var row = [scene.level(), scene.get_node("Voice").get_bus(), AudioServer.playback_speed_scale, events.duplicate()]
        for i in range(AudioServer.get_bus_count()):
            row.append([AudioServer.get_bus_name(i), AudioServer.get_bus_send(i),
                AudioServer.get_bus_volume_db(i), AudioServer.get_bus_volume_linear(i),
                AudioServer.is_bus_mute(i), AudioServer.is_bus_solo(i), AudioServer.is_bus_bypassing_effects(i),
                AudioServer.get_bus_channels(i), AudioServer.get_bus_effect_count(i)])
        rows.append(row)
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
JS = """
const {strict:assert}=await import('node:assert')
const voices=[]
const audio={play(asset,options,ended){
  assert.equal(asset,pkg.audioAssets[0])
  const v={...options,ended,stop(){},position(){return this.offset},
           mix(gain,pan,pitch){Object.assign(this,{gain,pan,pitch})}}
  voices.push(v)
  return v
}}
const root=pkg.instantiateScene(undefined,undefined,audio)
const game=pkg.createGame(root,undefined,undefined,audio)
const scene=pkg.entryNode(game.tree.root),server=game.tree.services.audioServer
const events=[],player=scene.get_node('Voice')
server.bus_layout_changed.connect(()=>events.push(['layout']))
server.bus_renamed.connect((i,a,b)=>events.push(['rename',i,a,b]))
const rows=[[scene.to_db(.125),scene.to_linear(-12),server.get_bus_index('absent')]]
player.play()
const expected=[10**(-12/20),.5*10**(-6/20),0,0,10**(-6/20),10**(-6/20),
                10**(-6/20),10**(-12/20),10**(-11/20),10**(-17/20),10**(-24/20),10**(-11/20)]
for(let step=0;step<12;step++){
  events.length=0
  scene.stage(step)
  assert.equal(voices.length,1)
  assert.ok(Math.abs(voices[0].gain-expected[step])<1e-6,'live bus gain at step '+step+': '+voices[0].gain)
  assert.equal(voices[0].pitch,step>=1&&step<7?1.25:1)
  const row=[scene.level(),player.get_bus(),server.playback_speed_scale,[...events]]
  for(let i=0;i<server.get_bus_count();i++)
    row.push([server.get_bus_name(i),server.get_bus_send(i),server.get_bus_volume_db(i),
              server.get_bus_volume_linear(i),server.is_bus_mute(i),server.is_bus_solo(i),
              server.is_bus_bypassing_effects(i),server.get_bus_channels(i),server.get_bus_effect_count(i)])
  rows.push(row)
}
assert.equal(pkg.entryNode(pkg.createGame().tree.root).level(),-6,'per-game volume restoration')
console.log(JSON.stringify(rows))
"""


def standalone(work):
    project=work/'standalone'
    project.mkdir()
    (project/'project.godot').write_text(PROJECT.split('[audio]')[0],'utf8')
    (project/'view.tscn').write_text("""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[node name="Root" type="Node"]
script = ExtResource("1")
""",'utf8')
    (project/'view.gd').write_text("""extends Node
func adjust(value: float) -> float:
    var old := AudioServer.get_bus_volume_db(0)
    AudioServer.set_bus_volume_db(0, value)
    return old
""",'utf8')
    module,ir,_,_=compile_case(project,work/'standalone-out')
    assert not ir['project_mode'] and 'audio' not in {f['id'] for f in ir['features']}
    assert replay(module,"""
const root=pkg.instantiateScene()
const first=pkg.createGame(root),other=pkg.createGame()
console.log(JSON.stringify([root.adjust(-12),first.tree.services.audioServer.get_bus_volume_db(0),
  root.adjust(-3),pkg.entryNode(other.tree.root).adjust(-4)]))
""")==[0,-12,-12,0]


def run(work, chrome):
    project=work/'project'
    project.mkdir()
    for name, body in [('project.godot',PROJECT),('view.tscn',SCENE),('view.gd',SCRIPT),('mix.tres',LAYOUT)]:
        (project/name).write_text(body,'utf8')
    (project/'alternative.tres').write_text(LAYOUT.replace('-6.0','-4.0').replace('-1.0','-8.0'),'utf8')
    wav=TESTS/'fixtures/audio/tone.wav'
    shutil.copyfile(wav,project/'tone.wav')
    module,ir,raw,records=compile_case(project,work/'out')
    assert {'audio','audio_server','audio_levels','audio_layout'} <= {f['id'] for f in ir['features']}
    assert [b['name'] for b in ir['project']['audio_buses']]==['Master','Effects','Menu','Music']
    assert (module.parent/ir['catalog']['res://tone.wav']['asset']).read_bytes()==wav.read_bytes()
    expected=oracle(project,NATIVE)
    actual=replay(module,JS)
    compare(actual,expected,tolerance=2e-6)
    for feature,change in [('AUDIO_BUS_EFFECT',{'effects':1}),('AUDIO_BUS',{'name':'Master'})]:
        bad=deepcopy(raw)
        bad['audioBuses'][1].update(change)
        try:
            link(project,bad,records)
        except Unsupported as error:
            assert error.issue['code']==feature,error.issue
        else:
            raise AssertionError(feature+' accepted')
    if chrome:
        subprocess.run(['node',TESTS/'web-audio-browser.cjs',module],cwd=HOME,check=True,timeout=60)
    standalone(work)
    print('PASS native audio layout, resource swaps, routing, volume conversions, live gain and singleton isolation')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-audio-',dir=base) as tmp:
        run(Path(tmp),parser.parse_args().chrome)
