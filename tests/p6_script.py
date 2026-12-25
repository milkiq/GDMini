"""Real Godot 4.8 -> trace -> JS. Compare event slices, never wall-clock frame counts."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,compare,read,save,link,build_payload
from source import PIN,Unsupported

PROJECT=TESTS/'p6_script'
DRIVER="""
extends SceneTree
var stages = []
var n
func _initialize():
    call_deferred("run")
func sample(label):
    stages.append([label,n.log_value,n.snapshot,n.single,n.many,n.empty,n.immediate,
        n.nested_value,n.typed_value,n.tween_state,n.frames,n.delayed,n.connected,n.arg_count])
func run():
    n = load("res://lab.tscn").instantiate()
    root.add_child(n)
    sample("ready")
    stages.append(["capture",n.square(-2),n.square(3),n.never_use_name_collision(11)])
    n.typed()
    n.step.emit(2)
    sample("one")
    n.step.emit(1)
    n.pair.emit(11,19)
    sample("many")
    n.start_callback()
    n.start_tween()
    n.nested()
    sample("waiting")
    n.reset.emit()
    sample("empty")
    n.reset.emit()
    sample("not-repeated")
    n.bind_methods()
    n.recursive()
    n.changed.emit(1)
    sample("reentrant")
    n.watch_frames()
    await process_frame
    sample("idle")
    await physics_frame
    sample("physics")
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(stages))
    quit()
"""
REPLAY="""
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root), stages=[]
const sample=label=>stages.push([label,n.log_value,n.snapshot,n.single,n.many,n.empty,n.immediate,
  n.nested_value,n.typed_value,n.tween_state,n.frames,n.delayed,n.connected,n.arg_count])
sample("ready")
stages.push(["capture",n.square(-2),n.square(3),n.never_use_name_collision(11)])
n.typed()
n.step.emit(2)
sample("one")
n.step.emit(1)
n.pair.emit(11,19)
sample("many")
n.start_callback()
n.start_tween()
n.nested()
sample("waiting")
n.reset.emit()
sample("empty")
n.reset.emit()
sample("not-repeated")
n.bind_methods()
n.recursive()
n.changed.emit(1)
sample("reentrant")
n.watch_frames()
game.tree.process(1/60)
sample("idle")
game.tree.physicsStep()
sample("physics")
console.log(JSON.stringify(stages))
"""

def run(dest):
    module,ir,raw,records=compile_case(PROJECT,dest)
    expected=oracle(PROJECT,DRIVER)
    got=replay(module,REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got,expected)
    assert got[2][1:4]==[32,4,2] and got[3][4]==[11,19]
    assert got[5][1:]==got[6][1:] and got[5][1]==321476589 and got[5][7]==38
    assert got[-1][-4:]==[2,3281,True,1]
    rejected=negative(raw,records)
    out=dest/'douyin';out.mkdir()
    build_payload(out,'douyin',ir,{})
    modules=read(out/'report/modules.json')
    assert 'dist/async.js' in modules and 'dist/collections.js' not in modules
    game=(out/'payload/game.js').read_text('utf8')
    assert not any(key in game for key in ('get_meta_list','get_instance_id','Missing metadata','Invalid deferred property'))
    summary=dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected,
                 asyncBytes=modules['dist/async.js'])
    save(dest/'summary.json',summary)
    print('PASS',len(got),'event slices',len(rejected),'guards')

def negative(raw,records):
    rejected={}
    def attempt(label,code,method=None,op=None,mutate=None,disabled=()):
        changes=deepcopy(records)
        if mutate:
            events=next(r['events'] for r in changes if r['events'][0]['function_name']==method)
            mutate(next(e for e in events if e['op']==op))
        try:issues=link(PROJECT,raw,changes,disabled)[2]
        except Unsupported as ex:issues=[ex.issue]
        assert any(i['code']==code and 'lab.gd' in i['where'] for i in issues),(label,issues)
        rejected[label]=code
    attempt('async-disabled','MODULE_DISABLED',disabled=('async',))
    attempt('dangling-method','LAMBDA_RECORD','_ready','write_lambda',lambda e:e['function'].update(serial=-1))
    attempt('wrong-script','LAMBDA_RECORD','_ready','write_lambda',lambda e:e['function'].update(script='res://other.gd'))
    attempt('lost-capture','LAMBDA_CAPTURE','_ready','write_lambda',lambda e:e['captures'][0].update(t='Color'))
    attempt('lost-owner','LAMBDA_SELF','_ready','write_lambda',lambda e:e.update(use_self=False))
    attempt('arity','CALLABLE_ARITY','square','write_call_builtin_type',lambda e:e.update(arguments=[]))
    attempt('await-destination','AWAIT_CONTEXT','twice','write_await',lambda e:e['target'].update(m='nil'))
    attempt('await-source','AWAIT_CONTEXT','twice','write_await',lambda e:e['operand'].update(i=99))
    attempt('missing-await','MISSING_AWAIT','twice','write_call_self_async',lambda e:e.update(op='write_call_self'))
    attempt('unknown-builtin','BUILTIN_METHOD','square','write_call_builtin_type',lambda e:e.update(method='constructor'))
    attempt('bad-method','CALLABLE_TARGET','bind_methods','write_construct',lambda e:e.update(arguments=e['arguments'][:1]))
    attempt('bound-type','CALLABLE_ARGUMENT','bind_methods','write_call',
            lambda e:e.update(arguments=[dict(m='self',i=0,t='Variant')]))
    return rejected

if __name__=='__main__':
    run(Path(sys.argv[1]).resolve())
