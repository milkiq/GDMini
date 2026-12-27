"""Native GL versus the actual web package, with typed and screen samplers."""
from p5_shared import Path,sys,TESTS,compile_case,oracle,replay,compare,save,link,build_payload
from source import Unsupported
from shaders import lower
sys.path.insert(0,str(TESTS.parent/'compat/p6'))
from canvas import visuals

PROJECT=TESTS/'p6_shader'
STEPS=[dict(name='initial'),dict(name='raised',tap=[42,42]),dict(name='restored',tap=[17,33])]
DRIVER="""extends SceneTree
func _initialize():go.call_deferred()
func go():
    var node = load("res://window.tscn").instantiate()
    root.add_child(node)
    var result = []
    for i in 3:
        var ink = node.stamp.get_shader_parameter("enamel")
        result.append([node.stamp == node.get_node("Brush").material,node.previous_edge,
            node.stamp.get_shader_parameter("edge"),ink.r,ink.g,ink.b])
        var event = InputEventScreenTouch.new()
        event.pressed = true
        event.position = Vector2(42,42)
        root.push_input(event,true)
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(result,"",true,true))
    quit()
"""
JS="""
const game=pkg.createGame(),node=game.tree.current_scene,rows=[]
for(let i=0;i<3;i++){
  const stamp=node.stamp,ink=stamp.get_shader_parameter('enamel')
  const frame=game.frame(.25)
  if(frame[1].effect?.time!==(i+1)*.25||!frame[2].effect||frame[3].effect)throw Error('Invalid material scope or clock')
  rows.push([stamp===node.get_node('Brush').material,node.previous_edge,stamp.get_shader_parameter('edge'),ink.r,ink.g,ink.b])
  node.toggle()
}
console.log(JSON.stringify(rows))
"""

def run(out,visual=True):
    dest=Path(out).resolve()
    module,ir,raw,events=compile_case(PROJECT,dest)
    _,files,issues=link(PROJECT,raw,events)
    assert not issues and any(p.endswith('.png') for p in files)
    if visual:
        pixels=visuals(PROJECT,dest,ir,files,STEPS,('webgl2',),peak=2)
        assert pixels['initial']['native']==pixels['restored']['native']!=pixels['raised']['native']
    expected=oracle(PROJECT,DRIVER)
    rows=replay(module,JS)
    save(dest/'official.json',expected)
    save(dest/'actual.json',rows)
    compare(rows,expected,tolerance=2e-6)
    try:build_payload(dest/'bad','douyin',ir,files,'canvas2d')
    except Unsupported as e:assert e.issue['code']=='SHADER_RENDERER'
    else:raise AssertionError('Canvas2D would silently lose a shader')
    group,_=lower('group','''shader_type canvas_item;
        render_mode unshaded, blend_mul;
        uniform sampler2D paper : hint_screen_texture, repeat_disable, filter_linear_mipmap;
        void fragment(){vec4 light=textureLod(paper, SCREEN_UV, 2.0); COLOR=light;}''',{})
    assert group['multiply'] and not group['additive'] and 'gmScreenLod(paper,' in group['fragment']
    assert group['uniforms'][0]['screen'] and group['uniforms'][0]['filter']=='linear_mipmap'
    light_only,_=lower('illuminated','shader_type canvas_item; render_mode light_only; void fragment(){}',{})
    assert light_only['lightMode']==2 and group['lightMode']==1
    for src in ('shader_type spatial;', 'shader_type canvas_item; render_mode unshaded,light_only; void fragment(){}',
                'shader_type canvas_item; void light(){}',
                'shader_type canvas_item; render_mode blend_mul,blend_add; void fragment(){}',
                'shader_type canvas_item; void fragment(){COLOR=textureLod(TEXTURE,UV,2.0);}',
                'shader_type canvas_item; uniform mat4 m; void vertex(){}',
                'shader_type canvas_item; uniform float a = sin(1.0); void fragment(){}',
                'shader_type canvas_item; void fragment(){NORMAL=vec3(1.);}',
                'shader_type canvas_item; #include "foo"'):
        try:lower('example',src,{})
        except Unsupported as e:assert e.issue['code'] in ('SHADER_PROFILE','SHADER_INITIALIZER')
        else:raise AssertionError(src)
    host=dest/'douyin'
    host.mkdir()
    build_payload(host,'douyin',ir,files,'webgl2')
    print('shader',len(rows),'events, group sampling and 10 invalid controls')

if __name__=='__main__':run(sys.argv[1],visual='--no-visual' not in sys.argv)
