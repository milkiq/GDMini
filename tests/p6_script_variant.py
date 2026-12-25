"""Script data, non-finite sentinels and a deferred Signal emitter."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,oracle,replay,compare,save,link,build_payload
from source import extract,read,Unsupported,PIN

PROJECT=TESTS/'p6_script_variant'
ROOTS=('dynamic_values','collection_values','sentinels','schedule','more_arrays','conversions','arithmetic','rng_values','iteration')
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var rows=[["data",n.dynamic_values({"token":3,"mark":"x"},[1,5],"é🚀b")],
              ["containers",n.collection_values()],
              ["float",n.sentinels(4.0),n.sentinels(-1.0)],
              ["queued",n.schedule(),n.observed],
              ["arrays",n.more_arrays()],
              ["conversions",n.conversions([1,-2,4],"a-12_3.8",TYPE_PACKED_INT64_ARRAY)],
              ["strings",n.conversions([9,3,1],"--8,7",TYPE_PACKED_FLOAT64_ARRAY)],
              ["arithmetic",n.arithmetic(10,2),n.arithmetic(-18,3)],
              ["random",n.rng_values()],
              ["iteration",n.iteration({4:"four",1:"one"}),n.iteration("ab🚀")]]
    await process_frame
    rows.append(["delivered",n.observed])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
REPLAY="""
const game=pkg.createGame(),n=pkg.entryNode(game.tree.root)
const rows=[["data",n.dynamic_values(new Map([["token",3],["mark","x"]]),[1,5],"é🚀b")],
            ["containers",n.collection_values()],
            ["float",n.sentinels(4.0),n.sentinels(-1.0)],
            ["queued",n.schedule(),n.observed],
            ["arrays",n.more_arrays()],
            ["conversions",n.conversions([1,-2,4],"a-12_3.8",31)],
            ["strings",n.conversions([9,3,1],"--8,7",33)],
            ["arithmetic",n.arithmetic(10,2),n.arithmetic(-18,3)],
            ["random",n.rng_values()],
            ["iteration",n.iteration(new Map([[4,"four"],[1,"one"]])),n.iteration("ab🚀")]]
game.tree.process(1/60)
rows.push(["delivered",n.observed])
for(const thunk of [()=>n.read_field({token:9}),()=>n.read_field(undefined),()=>n.path_of({get_path(){return "fake"}}),
    ()=>n.arithmetic(3,2),()=>n.conversions([2,3,4],"unexpected",24),()=>n.conversions([2,3,"4"],"bad",31)]){
  let denied=false
  try{thunk()}catch(e){denied=e instanceof TypeError}
  if(!denied)throw Error("Accepted an unlinked receiver")
}
console.log(JSON.stringify(rows))
"""

def verify(dest,raw,records):
    ir,files,issues=link(PROJECT,raw,records)
    assert not issues,issues
    build_payload(dest,'module',ir,files)
    expected=oracle(PROJECT,DRIVER)
    got=replay(dest/'payload/game.mjs',REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got,expected)
    assert got[3][2]==0 and got[-1][1]==19
    rejected={}
    for label,code in [('unknown-tag','LITERAL'),('missing-component','LITERAL'),('wrong-hash','SIGNATURE'),
                       ('missing-constructor-argument','SCRIPT_CONSTRUCTOR'),('invalid-conversion','VARIANT_CONVERSION')]:
        changed=deepcopy(records)
        if label=='wrong-hash':
            op=next(e for r in changed for e in r['events'] if isinstance(e.get('method'),dict) and e['method']['name']=='call')
            op['method']['signature']+=1
        elif label=='missing-constructor-argument':
            op=next(e for r in changed for e in r['events'] if isinstance(e.get('method'),dict)
                    and e['method']['class']=='GDScript' and e['method']['name']=='new')
            op['arguments']=[]
        elif label=='invalid-conversion':
            op=next(e for r in changed for e in r['events'] if e.get('function')=='convert')
            op['arguments'][1]=op['arguments'][0]
        else:
            value=next(e['constant'] for r in changed for e in r['events'] if e.get('constant',{}).get('special') and e['constant']['t']=='Vector3')
            if label=='unknown-tag':value['special'][0]='Infinity'
            else:value['special'].pop()
        try:issues=link(PROJECT,raw,changed)[2]
        except Unsupported as ex:issues=[ex.issue]
        assert any(i['code']==code for i in issues),(label,issues)
        rejected[label]=code
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected,
                                runtime_type_errors=6))
    print('PASS',len(got),'variant slices',len(rejected),'guards, 6 invalid values')

if __name__=='__main__':
    dest=Path(sys.argv[1]).resolve()
    dest.mkdir(parents=True,exist_ok=False)
    raw,records,issues=extract(PROJECT,trusted_plugins=True,script_roots=ROOTS)
    assert not issues,issues
    save(dest/'trace.json',[raw,records])
    verify(dest,raw,records)
