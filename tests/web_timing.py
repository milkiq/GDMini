"""Export a Timer scene and test scaled, unscaled, idle, physics and paused steps."""
import os
import shutil
import subprocess
import tempfile

from p5_shared import HOME, TESTS, Path, oracle, save
from cli import project_build
from source import toolcheck

SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]

[node name="Root" type="Node"]
script = ExtResource("1")

[node name="Fixed" type="Timer" parent="."]
process_callback = 0
one_shot = true
ignore_time_scale = true
autostart = true
wait_time = 0.025
'''

MAIN = '''extends Node
var normal := Timer.new()
var realtime := Timer.new()
var ran_physics := false
var ran_process := false

func settings() -> Array:
    var sample := Timer.new()
    sample.set_wait_time(0.25)
    sample.set_one_shot(true)
    sample.set_autostart(true)
    sample.set_timer_process_callback(Timer.TIMER_PROCESS_PHYSICS)
    sample.set_ignore_time_scale(true)
    sample.set_paused(true)
    var v := Engine.get_version_info()
    var row := [sample.get_wait_time(), sample.get_timer_process_callback(), sample.is_one_shot(),
        sample.has_autostart(), sample.is_paused(), sample.is_ignoring_time_scale(), sample.get_time_left(),
        Engine.get_time_scale(), Engine.get_physics_ticks_per_second(), Engine.max_physics_steps_per_frame,
        v.major, v.minor, v.patch, v.hex]
    sample.free()
    return row

func _ready():
    normal.name = "Scaled"
    realtime.name = "Real"
    normal.one_shot = true
    realtime.one_shot = true
    realtime.ignore_time_scale = true
    add_child(normal)
    add_child(realtime)
    normal.start(0.025)
    realtime.start(0.025)

func mode(scale: float, hold: bool):
    Engine.set_time_scale(scale)
    get_tree().paused = hold

func progress():
    var fixed: Timer = $Fixed
    return [normal.is_stopped(), realtime.is_stopped(), fixed.is_stopped(), ran_process, ran_physics,
        Engine.get_physics_frames(), Engine.get_process_frames(), Engine.get_main_loop()==get_tree()]

func _physics_process(_delta):
    ran_physics = Engine.is_in_physics_frame()

func _process(_delta):
    ran_process = not Engine.is_in_physics_frame()
'''

PROBE = '''extends SceneTree
func _initialize():
    var n = load("res://main.tscn").instantiate()
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(n.settings(), "", true, true))
    out.close()
    n.normal.free()
    n.realtime.free()
    n.free()
    quit()
'''

CHECK = '''
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const pkg=await import(pathToFileURL(process.argv[1]))
const spatial=!pkg.entryNode
const game=spatial?pkg.createGame({}).startGame():pkg.createGame()
const n=spatial?game.tree.current_scene:pkg.entryNode(game.tree.root)
assert.deepEqual(n.settings(),JSON.parse(readFileSync(process.argv[2],'utf8')))
const step=(scale,hold=false)=>{
  n.mode(scale,hold)
  if(spatial)game.step(1/60)
  else game.frame(1/60)
}
const active=(a,b,c,tick)=>assert.deepEqual(n.progress(),[a,b,c,true,true,tick,tick,true])
step(0)
active(false,false,false,1)
step(0,true)
active(false,false,false,2)
step(0)
active(false,true,true,3)
step(0.5)
step(0.5)
active(false,true,true,5)
step(1)
active(true,true,true,6)
console.log('PASS',spatial?'webgl3d':'webgl2','engine settings, native and dynamic timers with hit stop, pause and slow motion')
'''


def run(work):
    project = work / 'project'
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    (project / 'main.tscn').write_text(SCENE, 'utf8')
    (project / 'main.gd').write_text(MAIN, 'utf8')
    save(work / 'expected.json', oracle(project, PROBE))
    for renderer in ['webgl2', 'webgl3d']:
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        subprocess.run(['node', '--input-type=module', '-e', CHECK, dest / 'payload/game.mjs',
                        work / 'expected.json'], cwd=HOME, check=True, timeout=30)


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-timing-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
