"""Reference contract for native properties that collide with a linked script field."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,oracle,replay,compare,save,link,build_payload
from source import PIN,Unsupported,extract

PROJECT=TESTS/'p6_script_fields'
ROOTS=('set_index','typed_field','variant_field','read_field','check_viewport','mixed','enable','native_value')
DRIVER="""extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var picture=n.get_node("Picture")
    var script=n.get_node("Special")
    var token=n.texture
    var clock=n.get_node("Clock")
    var dict={}
    var rows=[]
    rows.append(["constructor", token!=null, n.get_children()[3]==picture, picture.texture==null])
    rows.append(["non-serialized", n.check_viewport(root, root.size)])
    rows.append(["children", n.set_index(3, token)==token, picture.texture==token])
    rows.append(["script", n.typed_field(n, null)==null, n.texture==null, picture.texture==token])
    rows.append(["specialized", n.typed_field(script, token)==token, script.texture==token])
    rows.append(["variant", n.variant_field(picture, null)==null, n.read_field(picture)==null])
    rows.append(["variant-script", n.variant_field(n, token)==token, n.read_field(n)==token])
    rows.append(["dictionary", n.variant_field(dict, 42)==42, n.read_field(dict)==42])
    rows.append(["restored", n.typed_field(picture, token)==token, n.read_field(picture)==token])
    rows.append(["different-types", n.mixed(n,"next")=="next", n.mixed(clock,true)==true, n.one_shot=="next"])
    rows.append(["narrow-write", n.enable(clock,false)==false, clock.one_shot==false])
    rows.append(["native", n.native_value(clock,0.25)==0.25, clock.wait_time==0.25])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const game=pkg.createGame(),n=pkg.entryNode(game.tree.root)
const picture=n.get_node("Picture"),script=n.get_node("Special"),plain=n.get_node("Plain")
const token=n.texture,dict=new Map(),rows=[],clock=n.get_node("Clock")
rows.push(["constructor", token!=null, n.get_children()[3]===picture, picture.texture===null])
rows.push(["non-serialized", n.check_viewport(game.tree.root,game.tree.root.size)])
rows.push(["children", n.set_index(3, token)===token, picture.texture===token])
rows.push(["script", n.typed_field(n, null)===null, n.texture===null, picture.texture===token])
rows.push(["specialized", n.typed_field(script, token)===token, script.texture===token])
rows.push(["variant", n.variant_field(picture, null)===null, n.read_field(picture)===null])
rows.push(["variant-script", n.variant_field(n, token)===token, n.read_field(n)===token])
rows.push(["dictionary", n.variant_field(dict, 42)===42, n.read_field(dict)===42])
rows.push(["restored", n.typed_field(picture, token)===token, n.read_field(picture)===token])
rows.push(["different-types", n.mixed(n,"next")==="next", n.mixed(clock,true)===true, n.one_shot==="next"])
rows.push(["narrow-write", n.enable(clock,false)===false, clock.one_shot===false])
rows.push(["native", n.native_value(clock,0.25)===0.25, clock.wait_time===0.25])
function reject(action){
    try{action()}catch(error){if(error instanceof TypeError)return; throw error}
    throw Error("accepted invalid property access")
}
for(const action of [
    ()=>n.set_index(0, token), ()=>n.typed_field(dict,token), ()=>n.typed_field(plain,token),
    ()=>n.variant_field(plain,token), ()=>n.read_field(plain), ()=>n.read_field({texture:token}),
    ()=>n.variant_field({texture:token},token), ()=>n.variant_field(n,picture),
    ()=>n.variant_field(picture,5), ()=>n.typed_field(n,{}), ()=>n.typed_field(picture,plain),
    ()=>n.mixed(clock,"not a bool"), ()=>n.mixed(n,false), ()=>n.enable(n,true),
    ()=>n.native_value(clock,"2.5"), ()=>n.native_value(plain,2.5)
])reject(action)
if("texture" in plain||picture.texture!==token||n.texture!==token||dict.get("texture")!==42||
   n.one_shot!=="next"||clock.one_shot!==false||clock.wait_time!==0.25)
    throw Error("rejected operation mutated an owner")
picture.queue_free()
game.tree.process(1/60)
reject(()=>n.read_field(picture))
reject(()=>n.variant_field(picture,token))
console.log(JSON.stringify(rows))
"""

def verify(dest,raw,records):
    ir,files,issues=link(PROJECT,raw,records)
    assert not issues,issues
    modules={feature['id'] for feature in ir['features']}
    assert 'ui_texture' in modules and not modules.intersection({'particles','lines'}),modules
    build_payload(dest,'module',ir,files)
    expected=oracle(PROJECT,DRIVER)
    got=replay(dest/'payload/game.mjs',REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got,expected)
    assert all(all(row[1:]) for row in got)
    rejected={}
    for label,code in [('unknown-property','MISSING_PROPERTY'),('node-time-left','MISSING_PROPERTY'),
                       ('readonly','READ_ONLY'),('unsafe','SYMBOL'),
                       ('wrong-value','SCRIPT_FIELD_TYPE'),('disabled','MODULE_DISABLED')]:
        changed=deepcopy(records)
        name='native_value' if label=='readonly' else 'set_index'
        method=next(r['events'] for r in changed if r['events'][0]['function_name']==name)
        write=next(e for e in method if e['op']=='write_set_named')
        if label=='wrong-value':write['source']=dict(m='arg',i=3,t='int')
        elif label=='readonly':
            item=next(e for e in method if e['op']=='add_parameter' and e['name']=='item')
            read=next(e for e in method if e['op']=='write_get_named')
            item['type']=write['target']['t']=read['source']['t']='Timer'
            write['name']='time_left'
        elif label!='disabled':write['name']={'unknown-property':'missing_slot','node-time-left':'time_left','unsafe':'__proto__'}[label]
        try:issues=link(PROJECT,raw,changed,['ui_texture'] if label=='disabled' else [])[2]
        except Unsupported as ex:issues=[ex.issue]
        feature={'node-time-left':'Node.time_left','readonly':'Timer.time_left'}.get(label)
        assert any(i['code']==code and (not feature or i['feature']==feature) for i in issues),(label,issues)
        rejected[label]=code
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),
                                 rejected=rejected,runtime_type_errors=18))
    print('PASS',len(got),'mixed field dispatch slices',len(rejected),'link guards, 18 invalid accesses')

if __name__=='__main__':
    dest=Path(sys.argv[1]).resolve()
    dest.mkdir(parents=True,exist_ok=False)
    raw,records,issues=extract(PROJECT,trusted_plugins=True,script_roots=ROOTS)
    assert not issues,issues
    save(dest/'trace.json',[raw,records])
    verify(dest,raw,records)
