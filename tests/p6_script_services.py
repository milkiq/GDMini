"""Compare script services at observable event boundaries with Godot 4.8."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,compare,read,save,link,build_payload
from source import PIN,Unsupported

PROJECT=TESTS/'p6_script_services'
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n = load("res://entry.tscn").instantiate()
    root.add_child(n)
    var rows = [["ready", n.services()]]
    n.schedule()
    n.get_node("Delay").timeout.emit()
    rows.append(["queued",n.counter,n.effects])
    await process_frame
    rows.append(["flushed",n.counter,n.effects,n.services()])
    rows.append(["vectors",n.sample_vectors()])
    rows.append(["math",n.math_values(-2.5,4),n.math_values(1.5,-6)])
    rows.append(["text",n.formats("  Bee🚀  ",-19),n.formats(" ",2)])
    for v in [0,1,7,923551]:
        rows.append(["random",n.random_draws(v)])
    rows.append(["host",n.host_name() == OS.get_name() and not n.host_name().is_empty()])
    rows.append(["editor guard",n.editor_branch(4),n.editor_branch(-4),n.runtime_guard(7)])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
REPLAY="""
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root), rows=[["ready",n.services()]]
n.schedule()
n.get_node("Delay").timeout.emit()
rows.push(["queued",n.counter,n.effects])
game.tree.process(1/60)
rows.push(["flushed",n.counter,n.effects,n.services()])
rows.push(["vectors",n.sample_vectors()])
rows.push(["math",n.math_values(-2.5,4),n.math_values(1.5,-6)])
rows.push(["text",n.formats("  Bee🚀  ",-19),n.formats(" ",2)])
for(const v of [0,1,7,923551])rows.push(["random",n.random_draws(v)])
rows.push(["host",n.host_name()==="MiniGame"])
rows.push(["editor guard",n.editor_branch(4),n.editor_branch(-4),n.runtime_guard(7)])
console.log(JSON.stringify(rows))
"""

def verify(module,ir,raw,records,dest):
    expected=oracle(PROJECT,DRIVER)
    got=replay(module,REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got[:3],expected[:3])
    compare(got[3:5],expected[3:5],tolerance=2e-6)
    compare(got[5:],expected[5:],tolerance=1e-14)
    assert got[0]==["ready",[True,False,True,True]]
    assert got[1][1:]==[3,1] and got[2][1:3]==[3,41]
    assert got[-2:]==[["host",True],["editor guard",6,-2,5]]
    generated=(dest/'report/generated.mjs').read_text('utf8')
    assert 'get_name(' in generated and 'get_model_name(' not in generated
    rejected=negative(raw,records)
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected))
    print('PASS',len(got),'service slices',len(rejected),'guards')

def negative(raw,records):
    rejected={}
    def attempt(label,code,method=None,old=None,new=None,disabled=()):
        changes=deepcopy(records)
        if method:
            events=next(r['events'] for r in changes if r['events'][0]['function_name']==method)
            item=next(e['constant'] for e in events if e['op']=='add_or_get_constant' and e['constant'].get('v')==old)
            item['v']=new
        try:issues=link(PROJECT,raw,changes,disabled)[2]
        except Unsupported as ex:issues=[ex.issue]
        assert any(i['code']==code and ('.gd' in i['where'] or (
            code=='MODULE_DISABLED' and i['where']=='resolved dependencies' and i['feature'] in disabled
        )) for i in issues),(label,issues)
        rejected[label]=code
    attempt('clock-disabled','MODULE_DISABLED',disabled=('script_services',))
    attempt('math-disabled','MODULE_DISABLED',disabled=('script_math',))
    attempt('random-disabled','MODULE_DISABLED',disabled=('random_range',))
    attempt('hidden-method','SYMBOL','services','count','constructor')
    attempt('non-script-method','SERVICE_TARGET','services','count','backendHelper')
    attempt('wrong-field','MISSING_PROPERTY','schedule','effects','missing')
    attempt('wrong-signal','MISSING_SIGNAL','schedule','packet','missing')
    for label,location,change,code,feature in [
        ('wrong-editor-hash','editor_branch','signature','SIGNATURE','Engine.is_editor_hint'),
        ('live-editor-branch','runtime_guard','not','MISSING_METHOD','OS.get_model_name'),
    ]:
        changed=deepcopy(records)
        operations=next(r['events'] for r in changed if r['events'][0]['function_name']==location)
        if change=='signature':
            desc=next(e['method'] for e in operations if isinstance(e.get('method'),dict) and e['method']['name']=='is_editor_hint')
            desc['signature']+=1
        else:
            negate=next(e for e in operations if e['op']=='write_unary_operator')
            for e in operations:
                if e['op']=='write_if':e['condition']=negate['left_operand']
            operations.remove(negate)
        issues=link(PROJECT,raw,changed)[2]
        assert any(i['code']==code and i['feature']==feature for i in issues),(label,issues)
        rejected[label]=code
    return rejected

if __name__=='__main__':
    dest=Path(sys.argv[1]).resolve()
    verify(*compile_case(PROJECT,dest),dest)
