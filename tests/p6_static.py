"""Pinned static built-ins, typed values and Variant guards, including mutations."""
from p5_shared import TESTS,Path,sys,save,compile_case,oracle,replay,compare,link
from source import Unsupported
from copy import deepcopy

PROJECT=TESTS/'p6_static'
DRIVER="""extends SceneTree
func _initialize():go.call_deferred()
func go():
    var sample=load("res://sample.tscn").instantiate()
    root.add_child(sample)
    var rows=[]
    for input in [[0.0,"red",0],[-1.0,"#03cf",10345],[1.789,"cobalt_water",4294967295],[3.14,"lime green",1623298300]]:
        rows.append(sample.evaluate(input[0],input[1],input[2]))
    rows.append(sample.color_input("aqua",0.375))
    rows.append(sample.color_input(Color(0.5,0.25,0.0,0.5),1))
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
JS="""
const sample=pkg.entryNode(pkg.createGame().tree.root)
const rows=[[0,'red',0],[-1,'#03cf',10345],[1.789,'cobalt_water',4294967295],[3.14,'lime green',1623298300]]
  .map(args=>sample.evaluate(...args))
rows.push(sample.color_input('aqua',0.375),sample.color_input(sample.sample_color(),1))
for(const [key,args] of [['evaluate',['0','red',0]],['evaluate',[0,true,0]],['evaluate',[0,'red',{}]],
                        ['color_input',[{},1]],['color_input',['blue',true]]]){
  let refused=false
  try{sample[key](...args)}catch(e){refused=e instanceof TypeError}
  if(!refused)throw Error('accepted '+key+' '+JSON.stringify(args))
}
console.log(JSON.stringify(rows))
"""

def run(out):
    dest=Path(out).resolve()
    module,ir,raw,events=compile_case(PROJECT,dest)
    expected=oracle(PROJECT,DRIVER)
    rows=replay(module,JS)
    save(dest/'official.json',expected)
    save(dest/'actual.json',rows)
    compare(rows,expected,tolerance=1e-6)
    for mutation,code in [('owner','BUILTIN_METHOD'),('instance','BUILTIN_RECEIVER'),('arity','BUILTIN_ARGS')]:
        changed=deepcopy(events)
        e=next(e for r in changed for e in r['events'] if e['op']=='write_call_builtin_type_static' and e['method']=='from_angle')
        if mutation=='owner':e['type']='Color'
        if mutation=='instance':e['method']='length'
        if mutation=='arity':e['arguments']=[]
        try:issues=link(PROJECT,raw,changed)[2]
        except Unsupported as error:issues=[error.issue]
        assert any(i['code']==code for i in issues),(code,issues)
    print('built-in methods',len(rows),'stock samples, 5 Variant guards and 3 bytecode mutations')

if __name__=='__main__':run(sys.argv[1])
