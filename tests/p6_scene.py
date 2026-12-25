"""One unmodified GDScript hierarchy on three native node types."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,compare,save,link
from source import Unsupported

PROJECT=TESTS/'p6_scene'
STOCK="""extends SceneTree
func _initialize():call_deferred("observe")
func observe():
    var scene = load("res://room.tscn")
    var a = scene.instantiate()
    root.add_child(a)
    var b = scene.instantiate()
    root.add_child(b)
    var d = a.anchor
    var m = a.neighbour
    var direction=a.get_meta("direction")
    var observations=[
      ["attached",a is Node2D,d is Marker2D,m is Node2D,a.peer(m),d.peer(a),m.peer(d)],
      ["inheritance",d is FocusGroup,a.get_script()==d.get_script(),m.get_script()==d.get_script()],
      ["refs",d.anchor==a,m.anchor==d,m.neighbour==d,b.anchor!=a.anchor,b.anchor.neighbour==b],
      ["ready",a.seen,d.seen,m.seen,a.starts,d.starts,m.starts],
      ["metadata",a.get_meta("zone"),direction.x,direction.y,d.has_meta("zone")],
      ["world",d.global_position.x,d.global_position.y,d.gizmo_extents]]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(observations))
    quit()
"""
JS="""
const game=pkg.createGame(),a=game.tree.current_scene
const b=game.tree.resources.scene('res://room.tscn').instantiate()
b.name='second'
game.tree.root.add_child(b)
const d=a.anchor,m=a.neighbour,direction=a.get_meta("direction")
console.log(JSON.stringify([
  ['attached',!!a.position,d.gizmo_extents===10,!!m.position,a.peer(m),d.peer(a),m.peer(d)],
  ['inheritance',d.get_script().get_global_name()==='FocusComponent',a.get_script()===d.get_script(),m.get_script()===d.get_script()],
  ['refs',d.anchor===a,m.anchor===d,m.neighbour===d,b.anchor!==a.anchor,b.anchor.neighbour===b],
  ['ready',a.seen,d.seen,m.seen,a.starts,d.starts,m.starts],
  ['metadata',a.get_meta('zone'),direction.x,direction.y,d.has_meta('zone')],
  ['world',d.global_position.x,d.global_position.y,d.gizmo_extents]]))
"""


def run(dest):
    dest=Path(dest).resolve()
    module,ir,raw,records=compile_case(PROJECT,dest)
    stock=oracle(PROJECT,STOCK)
    actual=replay(module,JS)
    save(dest/'reference.json',stock)
    save(dest/'actual.json',actual)
    compare(actual,stock)
    for key,path,code in [('anchor','Offstage','NODE_REFERENCE'),('anchor','Manager','NODE_REFERENCE_TYPE'),
                          ('metadata/bad:key',8,'METADATA_NAME')]:
        case=deepcopy(raw)
        case['scenes']['res://room.tscn']['nodes'][0]['props'].append([key,path])
        try:issues=link(PROJECT,case,records)[2]
        except Unsupported as err:issues=[err.issue]
        assert code in {i['code'] for i in issues},issues
    print('6 attachment and reference events, 3 rejection cases')


if __name__=='__main__':run(sys.argv[1])
