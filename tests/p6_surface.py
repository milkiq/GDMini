"""Two consumers of one live subviewport, plus native curve evaluation."""
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,compare,save,link
from copy import deepcopy
sys.path.insert(0,str(TESTS.parent/'compat/p6'))
from canvas import visuals

PROJECT=TESTS/'p6_surface'
DRIVER="""extends SceneTree
func _initialize():call_deferred("observe")
func observe():
    var screen=load("res://screen.tscn").instantiate()
    root.add_child(screen)
    var display=screen.get_node("Source")
    var thumb=screen.get_node("Preview")
    var rows=[[screen.root_ok,screen.samples,display.get_visible_rect().size.x,
        screen.get_node("Source/Mark").get_viewport()==display,
        screen.get_node("Source/Foot").get_window()==root,
        thumb.texture==screen.get_node("Copy").texture,thumb.texture.get_width()]]
    for x in [-0.2,0.0,0.1,0.25,0.27,0.3,0.45,0.5,0.88,1.0,1.2]:
        var c=screen.ink.sample(x)
        rows.append([x,screen.envelope.sample(x),screen.envelope.sample_baked(x),c.r,c.g,c.b,c.a])
    display.size=Vector2i(96,40)
    rows.append([display.size.x,display.size.y,thumb.texture.get_width(),thumb.texture.get_height()])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
JS="""
const game=pkg.createGame(),screen=game.tree.current_scene,display=screen.get_node("Source"),thumb=screen.get_node("Preview")
const rows=[[screen.root_ok,screen.samples,display.get_visible_rect().size.x,
  screen.get_node("Source/Mark").get_viewport()===display,
  screen.get_node("Source/Foot").get_window()===game.tree.root,
  thumb.texture===screen.get_node("Copy").texture,thumb.texture.width]]
const items=game.frame(0)
if(items.passes?.length!==1||items.passes[0].items.length!==2||items.length!==3)
  throw Error('Viewport draws leaked into parent or were collected twice')
for(const x of [-0.2,0,0.1,0.25,0.27,0.3,0.45,0.5,0.88,1,1.2]){
 const c=screen.ink.sample(x)
 rows.push([x,screen.envelope.sample(x),screen.envelope.sample_baked(x),c.r,c.g,c.b,c.a])
}
let signals=0
display.size_changed.connect(()=>signals++)
display.size=new display.size.constructor(96,40)
if(signals!==1||game.frame(0).passes[0].width!==96)throw Error('Resize was not observed')
rows.push([display.size.x,display.size.y,thumb.texture.width,thumb.texture.height])
console.log(JSON.stringify(rows))
"""
STEPS=[{'name':'shared'}, {'name':'moved','tap':[41,53]}, {'name':'again','tap':[76,29]}]


def run(dest,project=PROJECT,visual=True):
    dest=Path(dest).resolve()
    module,ir,raw,records=compile_case(project,dest)
    stock=oracle(project,DRIVER)
    result=replay(module,JS)
    save(dest/'official.json',stock)
    save(dest/'actual.json',result)
    compare(result,stock,tolerance=2e-6)
    if visual:visuals(project,dest,ir,{},STEPS)
    def change(case,name,field,value):
        node=next(n for n in case['scenes']['res://screen.tscn']['nodes'] if n['name']==name)
        node['props'].append([field,value])
    for name,key,value,code in [('Preview','texture',{'k':'ViewportTexture','viewport':'Sky'},'VIEWPORT_TEXTURE'),
                                ('Source','render_target_update_mode',0,'VIEWPORT_MODE')]:
        broken=deepcopy(raw)
        change(broken,name,key,value)
        issues=link(project,broken,records)[2]
        assert any(i['code']==code for i in issues),issues
    print('surface',len(stock),'events, 2 invalid controls')


if __name__=='__main__':run(sys.argv[1],visual='--no-visual' not in sys.argv)
