"""Compare notification order, cached commands, transforms and baked path queries."""
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,compare,save,link
sys.path.insert(0,str(TESTS.parent/'compat/p6'))
from canvas import visuals

PROJECT=TESTS/'p6_draw'
STEPS=[dict(name='ready')]+[dict(name=s,tap=[10,19]) for s in ['moved','repainted','hidden','shown']]
DRIVER="""extends SceneTree
func _initialize():go.call_deferred()
func go():
    var node = load("res://ink.tscn").instantiate()
    root.add_child(node)
    var result = []
    for point in [Vector2(-4,24),Vector2(15.5,12.5),Vector2(32.5,-14.7),Vector2(22,35),Vector2(64,37),Vector2(48,61),Vector2(-8,71)]:
        var v = node.sample(point)
        result.append([v.x,v.y,node.offset(point)])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(result,"",true,true))
    quit()
"""
JS="""
const game=pkg.createGame(),node=game.tree.current_scene,rows=[],events=[]
const V=node.position.constructor
for (const p of [[-4,24],[15.5,12.5],[32.5,-14.7],[22,35],[64,37],[48,61],[-8,71]]){
  const point=new V(...p),v=node.sample(point)
  rows.push([v.x,v.y,node.offset(point)])
}
for(let i=0;i<5;i++){
  game.frame(.02)
  const result=game.frame(.02)
  events.push([node.marks,node.visits,node.status,result.length])
  if(i<4)node.advance()
}
let rejected=false
try{node.draw_rect()}catch(e){rejected=/draw notification/.test(e.message)}
if(!rejected)throw Error('draw outside notification')
console.log(JSON.stringify({rows,events}))
"""

def run(out,visual=True):
    dest=Path(out).resolve()
    module,ir,raw,events=compile_case(PROJECT,dest)
    _,files,issues=link(PROJECT,raw,events)
    assert not issues
    expected=oracle(PROJECT,DRIVER)
    replayed=replay(module,JS)
    save(dest/'official.json',expected)
    save(dest/'actual.json',replayed)
    compare(replayed['rows'],expected,tolerance=1e-5)
    assert replayed['events']==[[1,1,1,7],[1,1,1,7],[2,2,2,7],[2,2,2,0],[3,3,3,7]],replayed['events']
    if visual:
        pixels=visuals(PROJECT,dest,ir,files,STEPS)
        assert len({p['native'] for p in pixels.values()})==4
        assert pixels['repainted']['native']==pixels['shown']['native']
    print('draw',len(STEPS),'notifications,',len(expected),'projection queries')

if __name__=='__main__':run(sys.argv[1],visual='--no-visual' not in sys.argv)
