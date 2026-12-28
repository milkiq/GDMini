"""AudioStreamPlaylist and listener probes with short, non-musical PCM test pulses."""
from pathlib import Path
import os
import struct
import tempfile

from p5_shared import HOME, compare, oracle, replay
from cli import project_build
from source import toolcheck


PROJECT = '''config_version=5
[application]
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[display]
window/size/viewport_width=160
window/size/viewport_height=96
[rendering]
renderer/rendering_method="gl_compatibility"
'''

SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[ext_resource type="AudioStreamPlaylist" path="res://queue.tres" id="2"]
[node name="Probe" type="Node"]
script = ExtResource("1")
[node name="Player" type="AudioStreamPlayer" parent="."]
stream = ExtResource("2")
'''

LISTENERS = '''[node name="First" type="AudioListener2D" parent="."]
current = true
position = Vector2(20, 30)
[node name="Second" type="AudioListener2D" parent="."]
position = Vector2(40, 50)
[node name="Speaker" type="AudioStreamPlayer2D" parent="."]
position = Vector2(60, 30)
stream = ExtResource("2")
'''

QUEUE = '''[gd_resource type="AudioStreamPlaylist" format=3]
[ext_resource type="AudioStreamWAV" path="res://first.tres" id="1"]
[ext_resource type="AudioStreamWAV" path="res://second.tres" id="2"]
[resource]
loop = false
fade_time = 0.0
stream_count = 3
stream_0 = ExtResource("1")
stream_2 = ExtResource("2")
'''

SCRIPT = '''extends Node
@onready var player: AudioStreamPlayer = $Player

func take(playback: AudioStreamPlayback, frames: int) -> Array:
    var data := playback.mix_audio(2.0, frames)
    var samples := []
    for i in range(data.size()):
        samples.append(data[i].x)
    return [playback.is_playing(), playback.get_loop_count(), playback.get_playback_position(), samples]

func exercise() -> Array:
    var queue := player.stream as AudioStreamPlaylist
    var first := queue.get_list_stream(0)
    var second := queue.get_list_stream(2)
    var rows := [[queue.get_stream_count(), queue.stream_count, queue.get_shuffle(), queue.has_loop(),
        queue.get_fade_time(), queue.get_length(), queue.get_bpm(), queue.is_meta_stream(),
        queue.is_monophonic(), queue.can_be_sampled(), queue.get_list_stream(1) == null,
        queue.stream_0 == first, queue.stream_2 == second]]
    var custom := AudioStreamPlaylist.new()
    rows.append([custom.loop, custom.shuffle, custom.fade_time, custom.stream_count,
        custom.get_length(), AudioStreamPlaylist.MAX_STREAMS])
    custom.set_list_stream(2, second)
    custom.set_stream_count(3)
    custom.stream_0 = first
    custom.stream_count = 1
    rows.append([custom.get_length(), custom.get_list_stream(2) == second])
    custom.stream_count = 3
    custom.set_fade_time(0.0)
    custom.set_loop(false)
    var pb := custom.instantiate_playback() as AudioStreamPlaybackPlaylist
    rows.append([pb is AudioStreamPlaybackPlaylist, pb.is_playing(), pb.get_playback_position()])
    pb.start()
    for count in [4, 8, 12, 5, 30]:
        rows.append(take(pb, count))
    custom.loop = true
    pb.start()
    for count in [4, 8, 12, 5, 30]:
        rows.append(take(pb, count))
    pb.stop()
    rows.append([pb.is_playing(), pb.get_loop_count(), pb.get_playback_position()])
    pb.seek(30.0 / 44100.0)
    rows.append([pb.is_playing(), pb.get_loop_count(), pb.get_playback_position()])
    custom.set_list_stream(2, second)
    rows.append([pb.is_playing(), pb.get_playback_position()])
    seed(725)
    queue.set_shuffle(true)
    queue.loop = true
    var other := queue.instantiate_playback()
    other.start()
    rows.append(take(other, 53))
    other.stop()
    queue.loop = false
    queue.shuffle = false
    return rows
'''

LISTENER_SCRIPT = '''
func listeners() -> Array:
    var a := $First as AudioListener2D
    var b := $Second as AudioListener2D
    var view := get_viewport()
    var rows := [[view.is_audio_listener_2d(), a.current, b.is_current(), view.get_audio_listener_2d() == a]]
    b.make_current()
    a.clear_current()
    rows.append([a.is_current(), b.current, view.get_audio_listener_2d() == b])
    remove_child(b)
    rows.append([b.is_current(), a.is_current(), view.get_audio_listener_2d() == null])
    add_child(b)
    rows.append([b.is_current(), view.get_audio_listener_2d() == b])
    view.audio_listener_enable_2d = false
    rows.append([view.is_audio_listener_2d(), b.is_current()])
    view.set_as_audio_listener_2d(true)
    a.current = true
    rows.append([a.is_current(), b.is_current(), view.get_audio_listener_2d() == a])
    return rows
'''

PROBE = '''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var node = load("res://main.tscn").instantiate()
    root.add_child(node)
    var rows = [node.exercise()]
    if node.has_method("listeners"):
        rows.append(node.listeners())
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    quit()
'''

DRIVER = '''
const {strict:assert}=await import('node:assert')
const spatial=!pkg.entryNode,voices=[],samples=new Map()
let now=0
const audio={sampleRate:44100,audioTime:()=>now,channels:key=>samples.get(key),
  play(asset,options,ended){
    const v={asset,...options,ended,position(){return this.offset},stop(){this.closed=true},
      mix(gain,pan,pitch){Object.assign(this,{gain,pan,pitch})}}
    voices.push(v)
    return v
  }}
const game=spatial?pkg.createGame({audio}).startGame():pkg.createGame(undefined,undefined,undefined,audio)
const root=spatial?game.tree.current_scene:pkg.entryNode(game.tree.root)
const player=root.get_node('Player'),queue=player.stream
for(const [index,count,amplitude] of [[0,8,8192/32767],[2,16,-16384/32767]]){
  const clip=queue.get_list_stream(index),data=new Float32Array(count).fill(amplitude)
  samples.set(clip.asset,{left:data,right:data,rate:44100})
}
const result=[root.exercise()]
if(!spatial)result.push(root.listeners())
player.play()
assert.equal(voices[0].asset,queue.get_list_stream(0).asset)
now=10/44100
if(spatial)game.step(1/60)
else game.frame(1/60)
assert.equal(voices.at(-1).asset,queue.get_list_stream(2).asset)
assert.ok(Math.abs(voices.at(-1).offset-2/44100)<1e-7)
player.stop()
if(!spatial){
  const speaker=root.get_node('Speaker')
  speaker.play()
  game.frame(1/60)
  assert.ok(Math.abs(voices.at(-1).pan-.125)<1e-6)
  speaker.stop()
}
console.log(JSON.stringify(result))
'''


def fixture(path, listeners=True):
    path.mkdir(exist_ok=True)
    for name, body in [('project.godot', PROJECT), ('main.tscn', SCENE + (LISTENERS if listeners else '')),
                       ('main.gd', SCRIPT + (LISTENER_SCRIPT if listeners else '')), ('queue.tres', QUEUE)]:
        (path / name).write_text(body, 'utf8')
    for name, frames, value in [('first', 8, 8192), ('second', 16, -16384)]:
        data = ', '.join(str(n) for n in struct.pack('<h', value) * frames)
        (path / (name + '.tres')).write_text('[gd_resource type="AudioStreamWAV" format=3]\n'
            '[resource]\nformat = 1\nmix_rate = 44100\ndata = PackedByteArray(' + data + ')\n', 'utf8')


def run(work):
    for renderer in ('webgl2', 'webgl3d'):
        listeners = renderer == 'webgl2'
        project, dest = work / (renderer + '-project'), work / renderer
        fixture(project, listeners)
        expected = oracle(project, PROBE)
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert 'audio_playlist' in result['features'] and 'dist/audio-playlist.js' in result['modules'], result
        assert ('dist/audio-listener-2d.js' in result['modules']) == listeners, result['modules']
        compare(replay(dest / 'payload/game.mjs', DRIVER), expected, renderer, tolerance=2e-6)
        print('PASS', renderer, 'playlist slots, shuffle, manual mix, live playback and listener selection')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=HOME / '.work', prefix='web-playlist-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))
