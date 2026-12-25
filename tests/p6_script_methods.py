"""A linked script method table must reject unknown names, types and hidden members."""
from p5_shared import TESTS,Path,sys,oracle,replay,compare,save,link,build_payload
from source import PIN,Unsupported,extract
from registry import Registry
from p6_script_resources import resource_scope
from p6_script_profile import profile_program

PROJECT=TESTS/'p6_script_methods'
ROOTS=('query','invoke','wrapped','send_later','inline')
SCOPE={'version':1,'resources':['res://entry.tscn'],'dynamicMethods':['increase']}
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var rows=[["probe",n.query("increase")],["callv",n.invoke("increase",[2])],
        ["call",n.inline("increase")],["bound",await n.wrapped("increase",[3,4])]]
    n.send_later("increase")
    rows.append(["queued",n.get_node("Counter").total])
    await process_frame
    rows.append(["done",n.get_node("Counter").total])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const game=pkg.createGame(),n=pkg.entryNode(game.tree.root)
const rows=[["probe",n.query("increase")],["callv",n.invoke("increase",[2])],
    ["call",n.inline("increase")],["bound",n.wrapped("increase",[3,4])]]
n.send_later("increase")
rows.push(["queued",n.get_node("Counter").total])
game.tree.process(1/60)
rows.push(["done",n.get_node("Counter").total])
for(const f of [
    ()=>n.query("private_operation"),()=>n.invoke("constructor",[]),()=>n.wrapped("get_node",[]),
    ()=>n.inline("toString"),()=>n.send_later("__proto__"),()=>n.invoke("increase",["2"]),
    ()=>n.invoke("increase",[]),()=>n.invoke("increase",[2,3,4])]){
  try{f();throw Error("invalid dispatch accepted")}catch(error){if(!(error instanceof TypeError))throw error}
}
console.log(JSON.stringify(rows))
"""
DENY="""
const n=pkg.entryNode(pkg.createGame().tree.root)
try{n.query("increase");throw Error("empty declaration ignored")}
catch(error){if(!(error instanceof TypeError)||!error.message.includes("outside declared scope"))throw error}
console.log("true")
"""

def verify(dest):
    dest.mkdir(parents=True,exist_ok=False)
    raw,records,issues=extract(PROJECT,resource_scope=SCOPE,script_roots=ROOTS)
    assert not issues,issues
    save(dest/'trace.json',[raw,records])
    report=raw['scriptProfile']
    assert report['mode']=='declared' and report['dynamic_methods']==['increase']
    assert report['omitted']==['res://target.gd::private_operation'],report
    ir,files,issues=link(PROJECT,raw,records)
    assert not issues,issues
    build_payload(dest,'module',ir,files)
    expected=oracle(PROJECT,DRIVER)
    got=replay(dest/'payload/game.mjs',REPLAY)
    save(dest/'official.json',expected);save(dest/'js.json',got)
    compare(got,expected)
    assert got[-1]==['done',25],got
    empty=dict(SCOPE,dynamicMethods=[])
    scene,events=profile_program(dict(raw,resourceScope=empty),records,Registry(),ROOTS)
    assert 'res://target.gd::increase' in scene['scriptProfile']['omitted']
    branch=dest/'deny';branch.mkdir()
    ir,files,issues=link(PROJECT,scene,events)
    assert not issues,issues
    build_payload(branch,'module',ir,files)
    assert replay(branch/'payload/game.mjs',DENY) is True
    rejected={}
    for key,names,code in [('unsafe',['prototype'],'SYMBOL'),('unknown',['no_such_method'],'METHOD_SCOPE'),
            ('duplicate',['increase','increase'],'METHOD_SCOPE'),('invalid',None,'METHOD_SCOPE')]:
        try:
            changed=resource_scope(dict(SCOPE,dynamicMethods=names))
            link(PROJECT,dict(raw,resourceScope=changed),records)
        except Unsupported as error:
            assert error.issue['code']==code,error
            rejected[key]=code
        else:raise AssertionError(key)
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected,
                                 runtime_type_errors=9))
    print('PASS',len(got),'method events',len(rejected),'guards, 9 runtime guards')

if __name__=='__main__':verify(Path(sys.argv[1]).resolve())
