"""The emitted scene factories must preserve instance isolation and shared Resources."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,oracle,replay,compare,save,link,build_payload
from source import PIN,extract
from emit import compile_js

PROJECT=TESTS/'p6_script_templates'
DRIVER="""extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var room=load("res://room.tscn").instantiate()
    root.add_child(room)
    var original=room.get_node("A/Nested/Marker")
    original.steps.append(9)
    original.attributes["count"]=42
    original.rules.limit=12
    original.set_meta("label","changed")
    room.spawn()
    var rows=[]
    for part in room.get_children():
        var item=part.get_node("Nested/Marker")
        rows.append([part.name,item.get_path(),item.owner==part,item.get_meta("label"),
            item.steps,item.attributes["count"],item.rules.limit,item.rules==original.rules,
            item==part.get_node("%Marker"),part.get_node("Follower").anchor==item,
            item.is_in_group("pieces"),item.global_position.x,item.global_position.y])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const game=pkg.createGame(),room=pkg.entryNode(game.tree.root)
const original=room.get_node("A/Nested/Marker")
original.steps.push(9)
original.attributes.set("count",42)
original.rules.limit=12
original.set_meta("label","changed")
room.spawn()
const rows=[]
for(const part of room.get_children()){
    const item=part.get_node("Nested/Marker")
    rows.push([part.name,item.get_path(),item.owner===part,item.get_meta("label"),
      item.steps,item.attributes.get("count"),item.rules.limit,item.rules===original.rules,
      item===part.get_node("%Marker"),part.get_node("Follower").anchor===item,
      item.is_in_group("pieces"),item.global_position.x,item.global_position.y])
}
const fresh=pkg.entryNode(pkg.createGame().tree.root).get_node("A/Nested/Marker")
if(fresh.rules===original.rules||fresh.rules.limit!==8||fresh.steps.length!==3)throw Error("Game state escaped its project")
console.log(JSON.stringify(rows))
"""

def verify(dest,raw,records):
    ir,files,issues=link(PROJECT,raw,records)
    assert not issues,issues
    snapshot=deepcopy(ir)
    js=compile_js(ir)
    assert ir==snapshot and compile_js(snapshot)==js
    factories=js.count('const buildNode')
    assert factories>=1,'Fixture did not exercise repeated scene code'
    assert 'const fileTable=' in js and 'repeated_scene_with_local_state.tscn' in js
    build_payload(dest,'module',ir,files)
    expected=oracle(PROJECT,DRIVER)
    got=replay(dest/'payload/game.mjs',REPLAY)
    save(dest/'official.json',expected);save(dest/'js.json',got)
    compare(got,expected)
    assert len(got)==6 and all(row[2] and all(row[7:11]) for row in got)
    assert all(row[5]==4 and row[6]==12 for row in got[1:])
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),
                                 factories=factories,independent_games=2))
    print('PASS',len(got),'repeated nodes and',factories,'factories')

if __name__=='__main__':
    dest=Path(sys.argv[1]).resolve()
    dest.mkdir(parents=True,exist_ok=False)
    raw,records,issues=extract(PROJECT)
    assert not issues,issues
    save(dest/'trace.json',[raw,records])
    verify(dest,raw,records)
