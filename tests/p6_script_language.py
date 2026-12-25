"""Named scripts, cross-node awaits, laziness and typed containers."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,compare,read,save,link
from source import PIN,Unsupported

PROJECT=TESTS/'p6_script_language'
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var rows = []
    for code in [2, 11, 7]:
        n.broadcast(code)
        rows.append(["signal",n.callbacks,n.gate.state,n.resumed])
    for a in [false,true]:
        for b in [false,true]:
            rows.append(["choice",n.choose(a,b),n.seen])
    rows.append(["defaults",n.with_defaults(),n.arithmetic(8),n.arithmetic(8,1)])
    n.schedule()
    rows.append(["callback",n.seen])
    var gate=n.gate
    rows.append(["initial",gate.observed,gate.limit,gate.balance,gate.adjusted])
    gate.limit=4
    rows.append(["outside",gate.observed,gate.limit,gate.balance,gate.adjusted])
    gate.invoke_args()
    rows.append(["inside",gate.observed,gate.limit,gate.balance,gate.adjusted])
    rows.append(["guards",gate.inspect_node(gate),gate.inspect_node(n),gate.pending(gate),gate.pending(null)])
    var values=[]
    for value in [null,0,1,[],[2],{},{"k":1},"","x",gate]:
        values.append(gate.truth_test(value))
    rows.append(["truth",values,gate.remainder(-9)])
    rows.append(["collections",n.collections(),n.counters.values(),n.lookup.keys()])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root), rows=[]
for(const code of [2,11,7]){
  n.broadcast(code)
  rows.push(["signal",n.callbacks,n.gate.state,n.resumed])
}
for(const a of [false,true])for(const b of [false,true])rows.push(["choice",n.choose(a,b),n.seen])
rows.push(["defaults",n.with_defaults(),n.arithmetic(8),n.arithmetic(8,1)])
n.schedule()
rows.push(["callback",n.seen])
const gate=n.gate
rows.push(["initial",gate.observed,gate.limit,gate.balance,gate.adjusted])
gate.limit=4
rows.push(["outside",gate.observed,gate.limit,gate.balance,gate.adjusted])
gate.invoke_args()
rows.push(["inside",gate.observed,gate.limit,gate.balance,gate.adjusted])
rows.push(["guards",gate.inspect_node(gate),gate.inspect_node(n),gate.pending(gate),gate.pending(null)])
rows.push(["truth",[null,0,1,[],[2],new Map(),new Map([["k",1]]),"","x",gate].map(v=>gate.truth_test(v)),gate.remainder(-9)])
rows.push(["collections",n.collections(),[...n.counters.values()],[...n.lookup.keys()]])
console.log(JSON.stringify(rows))
"""

def run(dest):
    module,ir,raw,records=compile_case(PROJECT,dest)
    expected=oracle(PROJECT,DRIVER)
    got=replay(module,REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got,expected)
    assert got[1]==['signal',13,11,18] and got[2][-1]==18
    assert [s[-1] for s in got[3:7]]==[1,2,3,5]
    assert got[-1]==['collections',25,[4,5,7],['beta','gamma']]
    rejected=negative(raw,records)
    report=dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected)
    save(dest/'summary.json',report)
    print('PASS',len(got),'language slices',len(rejected),'guards')

def negative(raw,records):
    rejected={}
    def attempt(label,code,method=None,op=None,mutate=None,disabled=()):
        changes=deepcopy(records)
        if mutate:
            events=next(r['events'] for r in changes if r['events'][0]['function_name']==method)
            mutate(next(e for e in events if e['op']==op))
        try:issues=link(PROJECT,raw,changes,disabled)[2]
        except Unsupported as ex:issues=[ex.issue]
        assert any(i['code']==code and '.gd' in i['where'] for i in issues),(label,issues)
        rejected[label]=code
    attempt('collections-disabled','MODULE_DISABLED',disabled=('collections',))
    attempt('broken-class','FUNCTION','choose','write_start',lambda e:e.update(script='res://other.gd'))
    attempt('bad-default','DEFAULT_PARAMETER','arithmetic','write_assign_default_parameter',lambda e:e['dst'].update(i=3))
    attempt('missing-default','DEFAULT_PARAMETER','arithmetic','end_parameters',lambda e:e.update(op='clear_temporaries'))
    attempt('bad-shortcut','CONTROL','choose','write_end_and',lambda e:e.update(op='write_end_or'))
    attempt('bad-branch','CONTROL','choose','write_ternary_true_expr',lambda e:e.update(op='write_ternary_false_expr'))
    attempt('invalid-collection','COLLECTION_CONSTRUCT','collections','write_construct_typed_array',
            lambda e:e.update(element_type='Color'))
    attempt('wrong-key','ARRAY_INDEX','collections','write_set',lambda e:e.update(index=e['target']))
    attempt('wrong-element','COLLECTION_VALUE','collections','write_set',lambda e:e.update(source=e['target']))
    attempt('bad-call','BUILTIN_METHOD','collections','write_call_builtin_type',lambda e:e.update(method='__proto__'))
    attempt('unlinked-class','CONVERSION','@implicit_ready','write_assign_with_conversion',
            lambda e:e['target'].update(t='script:res://bad.gd'))
    return rejected

if __name__=='__main__':
    run(Path(sys.argv[1]).resolve())
