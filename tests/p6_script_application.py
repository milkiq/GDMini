"""Optional local 4.8 comparison using actual, hash-pinned game and addon scripts."""
import argparse
from p6_script_plugin import prepare,PINS
from p5_shared import Path,oracle,replay,compare,save,link,build_payload
from source import extract,PIN

FILES={
    'scene/bee/template/common/HealthComp.gd':'f9a665697a348e9c3a0978f621fd380eb0624f01bef07474aac89fbfce9fecc4',
    'addons/phantom_camera/scripts/resources/tween_resource.gd':'79690d35585e656a8777977c80e0667f67fa9e58d3dec6dba3d47570b78852f0',
    'addons/phantom_camera/icons/phantom_camera_tween.svg':'92140ea47f48be25f49c5b5a3d977f32f2b726204d618fad663b0a300f2f7056',
}
ENTRY="""extends Node

var original: HealthComp
var active: HealthComp
var transition: PhantomCameraTween
var deaths: int

func _ready():
    original = HealthComp.new()
    original.health = 3
    active = original.create_component_obj() as HealthComp
    active.connect("die", func(): deaths += 1)
    active.ready()
    transition = PhantomCameraTween.new()

func customize():
    transition.duration = 2.5
    transition.transition = PhantomCameraTween.TransitionType.BOUNCE
    transition.ease = PhantomCameraTween.EaseType.EASE_OUT
"""
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://root.tscn").instantiate()
    root.add_child(n)
    var state=n.active
    var motion=n.transition
    var rows=[["ready",state!=n.original,state.health,state._current_health,state._flag,n.deaths],
        ["default",motion.duration,motion.transition,motion.ease]]
    state.hurt()
    rows.append(["default hit",state._current_health,n.deaths])
    state.hurt(2)
    rows.append(["threshold",state._current_health,n.deaths])
    state.hurt()
    rows.append(["below",state._current_health,n.deaths,n.original._current_health])
    n.customize()
    rows.append(["custom",motion.duration,motion.transition,motion.ease])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root), state=n.active, motion=n.transition
const rows=[["ready",state!==n.original,state.health,state._current_health,state._flag,n.deaths],
    ["default",motion.duration,motion.transition,motion.ease]]
state.hurt()
rows.push(["default hit",state._current_health,n.deaths])
state.hurt(2)
rows.push(["threshold",state._current_health,n.deaths])
state.hurt()
rows.push(["below",state._current_health,n.deaths,n.original._current_health])
n.customize()
rows.push(["custom",motion.duration,motion.transition,motion.ease])
console.log(JSON.stringify(rows))
"""

def run(project,dest):
    src=prepare(project,dest,FILES,ENTRY)
    raw,records,issues=extract(src,trusted_plugins=True,script_roots=('hurt','customize'))
    save(dest/'trace.json',[raw,records])
    assert not issues,issues
    ir,files,issues=link(src,raw,records)
    assert not issues,issues
    build_payload(dest,'module',ir,files)
    expected=oracle(src,DRIVER)
    got=replay(dest/'payload/game.mjs',REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got,expected)
    assert got[3]==['threshold',0,0] and got[4]==['below',-1,1,1] and got[5]==['custom',2.5,9,1]
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),
        component_hashes=PINS,source_hashes=FILES,scripts=sorted(ir['scripts']),
        scope='Original health component and tween configuration resource. No editor plugin or camera host.'))
    print('PASS',len(got),'application component slices')

if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('project',type=Path)
    args.add_argument('dest',type=Path)
    cfg=args.parse_args()
    run(cfg.project.resolve(),cfg.dest.resolve())
