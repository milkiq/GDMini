"""Optional local contract against unmodified third-party component scripts.

Only six known runtime files are copied. No plugin.cfg is activated. The
fixture intentionally exercises the project's tool Resource at runtime.
"""
import argparse
from p5_shared import TESTS,Path,oracle,replay,compare,read,save,link,build_payload
from source import extract,sha,PIN

BASE=Path('addons/godot_template/Base/Component')
PINS={
    'Common':'e91d9806a9c18a0260d3922c578f0f701dd9864414c84cfd039871f2cb2c2d98',
    'Component':'935d051105b07c68d10d8f6550270f0224900f8ec350f842293f70e71ecc05c4',
    'ComponentData':'05713205a6ca965919ed17f5d6255bc3ac0e9f7985fa976e7716d5a6e179bf44',
    'ComponentManager':'d9f5e37bead6cda3ff3f9670ec8d956673f893989e5cfee602bcf29e535f9af1',
    'ComponentOwner':'8a0b74e0e017fa8fdf197879b558c9f0b1ec45e521d7a61a236d0968c56170e3',
    'ComponentResource':'ca68b8bdd3115e56d55708a23699069f4297dfc870ce93f271e88a7956d973bf',
}
ENTRY="""extends Node

var manager: CgComponentManager
var holder: CgComponentOwner
var config: CgComponentResource
var data: CgComponentData
var original: CounterBehaviour
var active: CounterBehaviour
var registered: bool
var reused: bool
var detached: bool
var fallback: CgComponent

func _ready() -> void:
    manager = CgComponentManager.new()
    holder = CgComponentOwner.new()
    config = CgComponentResource.new()
    data = CgComponentData.new()
    original = CounterBehaviour.new()
    original.amount = 9
    config._component_class = original
    config._component_data = data
    holder.entity = self
    holder.componet_res_list.append(config)
    add_child(manager)
    add_child(holder)
    registered = manager.get_comp_owner(self) == holder
    active = manager.get_comp_by_type(self, CounterBehaviour) as CounterBehaviour
    fallback = manager.get_comp_by_type(self, CgComponent)
    detached = data.get_component_data_obj() != data
    data.shared = true
    reused = data.get_component_data_obj() == data
"""
BEHAVIOR="""class_name CounterBehaviour
extends CgComponent

@export var amount := 2
var notes := 0

func _ready() -> void:
    notes += amount

func _process(_delta: float) -> void:
    notes += 1

func _physics_process(_delta: float) -> void:
    notes += 2
"""
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://root.tscn").instantiate()
    root.add_child(n)
    var rows=[["links",n.registered,n.detached,n.reused,n.active._entity==n,n.active._component_data==n.data],
        ["identity",n.active!=n.original,n.active.amount,n.original.notes,n.fallback.get_script().get_global_name()],
        ["ready",n.active.notes]]
    n.holder._process(0.1)
    rows.append(["idle",n.active.notes])
    n.holder._physics_process(0.1)
    rows.append(["physics",n.active.notes])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root)
const rows=[["links",n.registered,n.detached,n.reused,n.active._entity===n,n.active._component_data===n.data],
  ["identity",n.active!==n.original,n.active.amount,n.original.notes,n.fallback.get_script().get_global_name()],
  ["ready",n.active.notes]]
n.holder._process(0.1)
rows.push(["idle",n.active.notes])
n.holder._physics_process(0.1)
rows.push(["physics",n.active.notes])
console.log(JSON.stringify(rows))
"""

def prepare(project,dest,extra=None,entry=ENTRY):
    if dest.resolve().is_relative_to(project.resolve()):raise ValueError('Output must be outside source project')
    files={}
    paths={BASE/name/(name+'.gd'):digest for name,digest in PINS.items()}
    paths.update(extra or {})
    for key,digest in paths.items():
        key=Path(key)
        if key.is_absolute() or '..' in key.parts:raise ValueError('Unexpected fixture path')
        data=(project/key).read_bytes()
        if sha(data)!=digest:raise ValueError('Unreviewed runtime source '+str(key))
        files[key]=data
    dest.mkdir(parents=True,exist_ok=False)
    src=dest/'fixture'
    for path,data in files.items():
        f=src/path
        f.parent.mkdir(parents=True,exist_ok=True)
        f.write_bytes(data)
    for key in ('root.tscn','project.godot'):
        (src/key).write_bytes((TESTS/'p6_script_resources'/key).read_bytes())
    (src/'root.gd').write_text(entry,encoding='utf8')
    (src/'counter.gd').write_text(BEHAVIOR,encoding='utf8')
    return src

def run(project,dest):
    src=prepare(project,dest)
    raw,records,issues=extract(src,trusted_plugins=True)
    save(dest/'trace.json',[raw,records])
    if issues:save(dest/'blocked.json',issues)
    assert not issues,issues
    ir,files,issues=link(src,raw,records)
    if issues:save(dest/'blocked.json',issues)
    assert not issues,issues
    build_payload(dest,'module',ir,files)
    expected=oracle(src,DRIVER)
    got=replay(dest/'payload/game.mjs',REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got,expected)
    assert got[0]==['links',True,True,True,True,True] and got[-1]==['physics',12]
    report=dict(status='pass',reference=PIN['editor_version'],events=len(got),source_hashes=PINS,
                scripts=sorted(ir['scripts']),scope='Unmodified component runtime. Editor plugin not activated.')
    save(dest/'summary.json',report)
    print('PASS',len(got),'plugin runtime slices')

if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('project',type=Path)
    args.add_argument('dest',type=Path)
    cfg=args.parse_args()
    run(cfg.project.resolve(),cfg.dest.resolve())
