"""Static class bindings and guarded dispatch through base Node / Variant slots."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,compare,save,link
from source import PIN,Unsupported

PROJECT=TESTS/'p6_script_dispatch'
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var rows=[["identity",n.check_types()],["signal",n.fire()],["repeat",n.fire()]]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root)
const rows=[["identity",n.check_types()],["signal",n.fire()],["repeat",n.fire()]]
n.emitter=n.get_node("Plain")
let rejected=false
try{n.fire()}catch(error){rejected=error.message.includes("Missing script member")}
if(!rejected)throw Error("unguarded base Node dispatch")
console.log(JSON.stringify(rows))
"""

def verify(module,ir,raw,records,dest):
    expected=oracle(PROJECT,DRIVER)
    got=replay(module,REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got,expected)
    assert got[1]==['signal',[7,-1]] and got[2]==['repeat',[14,-1]]
    rejected={}
    for label,value,code in [('native-not-supported','Node3D','MISSING_CLASS'),('unsafe-name','constructor','SYMBOL')]:
        changed=deepcopy(records)
        method=next(r['events'] for r in changed if r['events'][0]['function_name']=='identify')
        key=next(e['constant'] for e in method if e.get('constant',{}).get('v')=='CustomIdentity')
        key['v']=value
        try:issues=link(PROJECT,raw,changed)[2]
        except Unsupported as ex:issues=[ex.issue]
        assert any(i['code']==code for i in issues),(label,issues)
        rejected[label]=code
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected,
                                runtime_type_errors=1))
    print('PASS',len(got),'dispatch slices',len(rejected),'guards, 1 invalid receiver')

if __name__=='__main__':
    dest=Path(sys.argv[1]).resolve()
    verify(*compile_case(PROJECT,dest),dest)
