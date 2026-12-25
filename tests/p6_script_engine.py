"""Per-game singleton registration, project settings and runtime clock overrides."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,compare,save,link
from source import PIN,Unsupported

PROJECT=TESTS/'p6_script_engine'
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var rows=[["start",n.probe()],["calls",n.check_calls()],["clamp",n.adjust(-1.0)],["override",n.adjust(0.8)],
        ["defaults",n.inspect_defaults()],["engine",n.version()]]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
REPLAY="""
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root)
const rows=[["start",n.probe()],["calls",n.check_calls()],["clamp",n.adjust(-1.0)]]
if(game.clock.jitter!==0)throw Error("negative jitter not clamped")
rows.push(["override",n.adjust(0.8)])
rows.push(["defaults",n.inspect_defaults()])
rows.push(["engine",n.version()])
if(game.clock.jitter!==0.8)throw Error("clock missed a runtime Engine write")
const other=pkg.createGame(), m=pkg.entryNode(other.tree.root)
if(other.clock.jitter!==0.25||game.clock.jitter!==0.8||
    JSON.stringify(m.check_calls())!==JSON.stringify(rows[1][1]))throw Error("cross-game singleton leakage")
console.log(JSON.stringify(rows))
"""

def verify(module,ir,raw,records,dest):
    expected=oracle(PROJECT,DRIVER)
    got=replay(module,REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got,expected,tolerance=1e-12)
    assert got[0][1]==[True,True,0,0.25,452,273,True,0.7]
    assert got[1]==['calls',[-1,1,2]] and got[2]==['clamp',0] and got[3]==['override',0.8]
    assert got[-1][1][:4]==[True,4,8,0] and got[-1][1][6]==PIN['commit']
    rejected={}
    for label,code in [('missing-defaults','NATIVE_PROPERTIES'),('altered-method','METHOD_SIGNATURE'),
                       ('escaped-node','MISSING_METHOD')]:
        changed=deepcopy(records)
        snapshot=deepcopy(raw)
        events=next(r['events'] for r in changed if r['events'][0]['function_name']=='inspect_defaults')
        read=next(e for e in events if isinstance(e.get('method'),dict) and e['method']['name']=='get_property_list')
        if label=='missing-defaults':del snapshot['nativeProperties']
        elif label=='altered-method':read['method']['signature']+=1
        else:
            event=next(e for e in events if e['op']=='write_call' and e['function_name']=='free')
            event['function_name']='hide'
        try:issues=link(PROJECT,snapshot,changed)[2]
        except Unsupported as e:issues=[e.issue]
        assert any(i['code']==code for i in issues),(label,issues)
        rejected[label]=code
    for label,key,name,code in [('scope','StatusProbe','Unknown','ENGINE_SINGLETON'),
        ('project','display/window/size/viewport_width','auth/password','PROJECT_SETTING')]:
        changed=deepcopy(records)
        target=next(r['events'] for r in changed if r['events'][0]['function_name']=='probe')
        value=next(e['constant'] for e in target if e.get('constant',{}).get('v')==key)
        value['v']=name
        try:issues=link(PROJECT,raw,changed)[2]
        except Unsupported as e:issues=[e.issue]
        assert any(i['code']==code for i in issues),(label,issues)
        rejected[label]=code
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected,
                                isolatedGames=2))
    print('PASS',len(got),'engine slices',len(rejected),'guards and independent game sessions')

if __name__=='__main__':
    dest=Path(sys.argv[1]).resolve()
    verify(*compile_case(PROJECT,dest),dest)
