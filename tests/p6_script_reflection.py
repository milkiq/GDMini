"""Declared script member metadata, direct enumeration and bounded access."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,oracle,replay,compare,save,link,build_payload
from source import extract,Unsupported,PIN
from p6_script_resources import resource_scope

PROJECT=TESTS/'p6_script_reflection'
ROOTS=('shape','change','query','read_start')
SCOPE={'version':1,'resources':['res://entry.tscn'],'dynamicMethods':['increase'],
       'dynamicProperties':{'res://counter.gd':['total']},'scriptMetadata':True}
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var target = n.get_node("Counter")
    var rows=[["shape",n.shape(target,"start")],["write",n.change("total",18)],
        ["read",n.query(target,"total")],["key collision",n.read_start({"start":12})]]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
REPLAY="""
const game=pkg.createGame(),n=pkg.entryNode(game.tree.root),target=n.get_node("Counter")
const rows=[["shape",n.shape(target,"start")],["write",n.change("total",18)],
  ["read",n.query(target,"total")],["key collision",n.read_start(new Map([["start",12]]))]]
for(const thunk of [()=>n.change("secret",7),()=>n.change("total",1.5),()=>n.query(target,"constructor"),
  ()=>n.query(n,"total"),()=>n.query(n.get_node("Plain"),"total"),()=>n.query({total:19},"total")]){
  let denied=false
  try{thunk()}catch(e){denied=e instanceof TypeError}
  if(!denied)throw Error("unlinked or mistyped access allowed")
}
if(n.total!==23||target.total!==18||target.secret!=="not exported")throw Error("denied write leaked")
console.log(JSON.stringify(rows))
"""

def verify(dest,raw,records):
    ir,files,issues=link(PROJECT,raw,records)
    assert not issues,issues
    assert 'metadata_projection' in raw['scriptProfile']
    assert {item.split('::')[-1] for item in ir['metadata_sites']}=={
        'get','set','has_signal','get_method_list','get_property_list'}
    build_payload(dest,'module',ir,files)
    expected=oracle(PROJECT,DRIVER)
    got=replay(dest/'payload/game.mjs',REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got,expected)
    assert got[1][1]==[5,18] and got[3][1]==12,got
    rejected={}
    for label,code in [('missing-metadata','PROPERTY_SCOPE'),('sneak-field','PROPERTY_SCOPE'),
                       ('wrong-method','METADATA_SCOPE'),('retained-projection','METADATA_SCOPE')]:
        snapshot=deepcopy(raw)
        changed=deepcopy(records)
        target=snapshot['scripts']['res://counter.gd']
        if label=='missing-metadata':del target['property_metadata']
        elif label=='sneak-field':target['property_metadata'][0]['name']='secret'
        elif label=='wrong-method':target['method_metadata'][0]['args'].pop()
        else:
            events=next(r['events'] for r in changed if r['events'][0]['function_name']=='shape')
            pos=next(i for i,e in enumerate(events) if e.get('function_name')=='get_property_list')
            events.insert(pos+1,dict(op='write_newline',line=99))
        try:issues=link(PROJECT,snapshot,changed)[2]
        except Unsupported as ex:issues=[ex.issue]
        assert any(i['code']==code for i in issues),(label,issues)
        rejected[label]=code
    for label,value,code in [('dangerous',['__proto__'],'SYMBOL'),('repeated',['total','total'],'PROPERTY_SCOPE'),
                             ('path',{'res://../foo.gd':['total']},'RESOURCE_PATH')]:
        try:resource_scope(dict(SCOPE,dynamicProperties=value))
        except Unsupported as ex:
            assert ex.issue['code']==code,ex
            rejected[label]=code
        else:raise AssertionError(label)
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected,
                                runtime_type_errors=6))
    print('PASS',len(got),'reflection slices',len(rejected),'guards, 6 receiver or type errors')

if __name__=='__main__':
    dest=Path(sys.argv[1]).resolve()
    dest.mkdir(parents=True,exist_ok=False)
    raw,records,issues=extract(PROJECT,resource_scope=SCOPE,script_roots=ROOTS)
    assert not issues,issues
    save(dest/'trace.json',[raw,records])
    verify(dest,raw,records)
