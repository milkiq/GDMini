"""Array[Node] stores deferred NodePaths. Do not rebind ordinary path or text arrays."""
from p5_shared import sys,TESTS,Path,compile_case,save,oracle,replay,link
from copy import deepcopy
from source import Unsupported

PROJECT=TESTS/'p6_node_arrays'
DRIVER="""extends SceneTree
func _initialize():go.call_deferred()
func go():
    var source=load("res://rack.tscn").instantiate()
    root.add_child(source)
    var result=[]
    for rack in [source,source.clone_rack(7),source.clone_rack(15)]:
        if rack!=source:root.add_child(rack)
        var left=rack.get_node("Group/Left")
        var right=rack.get_node("Right")
        left.light()
        right.light()
        result.append([rack.lamps[0]==right,rack.lamps[1]==left,rack.members[0]==rack,
            rack.members[1]==rack.get_node("Group"),rack.members[2]==rack.members[3],
            str(rack.paths[0]),rack.captions[1],rack.light_count])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(result))
    quit()
"""
JS="""
const game=pkg.createGame()
const source=pkg.entryNode(game.tree.root)
const out=[]
for(const rack of [source,source.clone_rack(7),source.clone_rack(15)]){
  if(rack!==source)game.tree.root.add_child(rack)
  const left=rack.get_node('Group/Left'),right=rack.get_node('Right')
  left.light();right.light()
  out.push([rack.lamps[0]===right,rack.lamps[1]===left,rack.members[0]===rack,
    rack.members[1]===rack.get_node('Group'),rack.members[2]===rack.members[3],
    rack.paths[0],rack.captions[1],rack.light_count])
}
console.log(JSON.stringify(out))
"""

def run(out):
    dest=Path(out).resolve()
    dest.mkdir(parents=True)
    expected=oracle(PROJECT,DRIVER)
    save(dest/'official.json',expected)
    module,ir,raw,events=compile_case(PROJECT,dest/'game')
    rows=replay(module,JS)
    save(dest/'actual.json',rows)
    assert rows==expected,(rows,expected)
    for key,code in [('Missing','NODE_REFERENCE'),('Group','NODE_REFERENCE_TYPE'),(7,'NODE_REFERENCE_TYPE')]:
        source=deepcopy(raw)
        node=source['scenes']['res://rack.tscn']['nodes'][0]
        dict(node['props'])['lamps']['v'][1]=key
        try:issues=link(PROJECT,source,events)[2]
        except Unsupported as e:issues=[e.issue]
        assert any(i['code']==code for i in issues),(key,issues)
    print('node arrays',rows,'and 3 malformed references')

if __name__=='__main__':run(sys.argv[1])
