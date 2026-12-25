"""Golden behavior for dynamic operands, typed arrays and 2D affine values."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,compare,save,link
from source import PIN,Unsupported

PROJECT=TESTS/'p6_script_values'
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var rows=[["geometry",n.geometry(0.0),n.geometry(0.8)],["limits",n.limits(5),n.limits(9)],["path",n.sample_path()],
        ["nodes",n.nodes()],["dynamic",n.dynamic(2,4,[2,4,6]),n.dynamic(-1.5,7,[1,2,3])],
        ["bits",n.binary(7),n.binary(-11)],["mixed",n.mixed()]]
    for length in [0,1,16,17,23,33,127]:
        rows.append(["sort",n.order(length)])
    rows.append(["writeback",n.offset(),n.offset(),n.invert(11)])
    rows.append(["components",n.coordinates(0),n.coordinates(1)])
    rows.append(["containers",n.values(&"",^"","a🚀/leaf"),n.values(&"jump",^"A","res://a/b.tscn")])
    for row in [["a🚀:b::o"," -1.25e1x"],[":::a::o:f","2.6e"],["","no number"],["é/b.o","3.14159265358979"]]:
        rows.append(["strings",n.strings(row[0],row[1])])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
REPLAY="""
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root)
const rows=[["geometry",n.geometry(0.0),n.geometry(0.8)],["limits",n.limits(5),n.limits(9)],["path",n.sample_path()],
    ["nodes",n.nodes()],["dynamic",n.dynamic(2,4,[2,4,6]),n.dynamic(-1.5,7,[1,2,3])],
    ["bits",n.binary(7),n.binary(-11)],["mixed",n.mixed()]]
for(const length of [0,1,16,17,23,33,127])rows.push(["sort",n.order(length)])
rows.push(["writeback",n.offset(),n.offset(),n.invert(11)])
rows.push(["components",n.coordinates(0),n.coordinates(1)])
rows.push(["containers",n.values("","","a🚀/leaf"),n.values("jump","A","res://a/b.tscn")])
for(const [text,num] of [["a🚀:b::o"," -1.25e1x"],[":::a::o:f","2.6e"],["","no number"],["é/b.o","3.14159265358979"]]){
  rows.push(["strings",n.strings(text,num)])
}
for(const index of [-1,2]){
  let rejected=false
  try{n.coordinates(index)}catch(error){rejected=error instanceof RangeError}
  if(!rejected)throw Error("invalid vector coordinate accepted")
}
let failed=false
try{n.invert(true)}catch(error){failed=error instanceof TypeError}
if(!failed)throw Error("GDScript does not negate bool")
for(const [a,b,list] of [[2,3,"not an array"],[3,"bad",[1]],[null,2,[1]]]){
  let rejected=false
  try{n.dynamic(a,b,list)}catch(error){rejected=error instanceof TypeError}
  if(!rejected)throw Error("unsafe numeric or iteration coercion")
}
console.log(JSON.stringify(rows))
"""

def verify(module,ir,raw,records,dest):
    expected=oracle(PROJECT,DRIVER)
    got=replay(module,REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got[0],expected[0],tolerance=3e-6)
    compare(got[1:6],expected[1:6])
    compare(got[6],expected[6],tolerance=2e-7)
    compare(got[7:],expected[7:])
    assert got[3]==['nodes',[7,8]] and got[2]==['path',[2,11,-7,True]]
    rejected={}
    for label,code in [('vector4','MODULE_DISABLED'),('transform_2d','MODULE_DISABLED'),
                       ('transform_bindings','MODULE_DISABLED'),('bad-transform','LITERAL')]:
        changed=deepcopy(records)
        disabled=() if label=='bad-transform' else (label,)
        if not disabled:
            literal=next(e['constant'] for r in changed for e in r['events'] if e.get('constant',{}).get('t')=='Transform2D')
            literal['v'].pop()
        try:issues=link(PROJECT,raw,changed,disabled)[2]
        except Unsupported as e:issues=[e.issue]
        assert any(i['code']==code for i in issues),(label,issues)
        rejected[label]=code
    for label,op in [('wrong-writeback','write_jump_if_shared'),('missing-end','write_end_jump_if_shared')]:
        changed=deepcopy(records)
        event=next(e for r in changed if r['events'][0]['function_name']=='offset' for e in r['events'] if e['op']==op)
        if op=='write_jump_if_shared':event['value']['i']+=13
        else:event['op']='clear_temporaries'
        issues=link(PROJECT,raw,changed)[2]
        assert any(i['code'] in ('WRITEBACK','CONTROL') for i in issues),(label,issues)
        rejected[label]='WRITEBACK'
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected,
                                runtime_type_errors=6))
    print('PASS',len(got),'value slices',len(rejected),'guards, 6 dynamic runtime errors')

if __name__=='__main__':
    dest=Path(sys.argv[1]).resolve()
    verify(*compile_case(PROJECT,dest),dest)
