"""Camera shake and procedural fields. Exercise float32 and signed lattice hashes."""
from p5_shared import Path,sys,TESTS,compile_case,oracle,replay,save,compare
from source import Unsupported,frontend_errors,SAMPLER_DIAGNOSTIC
from sprites import _region
PROJECT=TESTS/'p6_noise'
DRIVER="""extends SceneTree
func _initialize():
    var sampler = load("res://entry.tscn").instantiate()
    var rows = []
    for mode in [false,true]:
        for seed_value in [-1049,0,1,1862974201]:
            for i in range(-24,25):
                var p = Vector2(i*0.125,i*i*0.041 - 0.2)
                rows.append(sampler.sample(p,seed_value,mode))
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    sampler.free()
    quit()
"""
JS="""
const n=pkg.createGame().tree.current_scene,rows=[]
for(const mode of [false,true])for(const seed of [-1049,0,1,1862974201]){
  for(let i=-24;i<=24;i++){
    const p={x:Math.fround(i*.125),y:Math.fround(i*i*.041-.2)}
    rows.push(n.sample(p,seed,mode))
  }
}
console.log(JSON.stringify(rows))
"""
def run(out):
    dest=Path(out).resolve()
    module,ir,raw,events=compile_case(PROJECT,dest)
    assert 'Jordan Peck' in module.read_text('utf8')
    expected=oracle(PROJECT,DRIVER)
    got=replay(module,JS)
    save(dest/'official.json',expected)
    save(dest/'actual.json',got)
    error=max(abs(a-b) for a,b in zip(got,expected))
    print('noise',len(expected),'samples, max error',error)
    compare(got,expected,tolerance=2e-6)
    assert any(x>0 for x in expected) and any(x<0 for x in expected)
    _region([0,2.88213992118835,28,77.1178970336914],[28,80],'roundtrip')
    for r in ([0,2,28,78.01],[0,80,28,.00001],[0,0,29,80]):
        try:_region(list(r),[28,80],'overflow')
        except Unsupported as e:assert e.issue['code']=='SPRITE_REGION'
        else:raise AssertionError(r)
    shader=SAMPLER_DIAGNOSTIC+'\n   at: _dump_node_code (servers/rendering/shader_compiler.cpp:1346)'
    assert frontend_errors(shader,False)==[]
    assert frontend_errors(shader.replace('1346','1347'),False)==[SAMPLER_DIAGNOSTIC]
    assert frontend_errors(shader+'\nSCRIPT ERROR: invalid',True,True)==['SCRIPT ERROR: invalid']
    text='Unloading addon: editor\nERROR: Cannot get path of node as it is not in a scene tree.\n   at: get_path (scene/main/node.cpp:2463)'
    assert frontend_errors(text,True,True)
    assert frontend_errors('ERROR: Failed loading resource: unknown file',True,True)
    addon=('res://addons/phantom_camera/',)
    updater=("Unloading addon: res://addons/phantom_camera/plugin.cfg\n"
             "SCRIPT ERROR: Trying to assign value of type 'Dictionary' to a variable of type 'Array'.\n"
             "   at: _request_request_completed (res://addons/phantom_camera/scripts/panel/updater/update_button.gd:62)\n"
             "   GDScript backtrace (most recent call first):\n"
             "       [0] _request_request_completed (res://addons/phantom_camera/scripts/panel/updater/update_button.gd:62)\n")
    assert frontend_errors(updater,True,True,addon)==[]
    assert frontend_errors(updater,True,False,addon)
    assert frontend_errors(updater,False,True,addon)
    assert frontend_errors(updater,True,True,('res://addons/other/',))
    importer=("Unloading addon: res://addons/phantom_camera/plugin.cfg\n"
              "SCRIPT ERROR: Bad import.\n"
              "   at: helper (res://addons/phantom_camera/importer.gd:12)\n"
              "   GDScript backtrace (most recent call first):\n"
              "       [0] helper (res://addons/phantom_camera/importer.gd:12)\n"
              "       [1] _import (res://addons/phantom_camera/importer.gd:25)\n")
    assert frontend_errors(importer,True,True,addon)==['SCRIPT ERROR: Bad import.']
    mixed=("Unloading addon: res://addons/phantom_camera/plugin.cfg\n"
           "SCRIPT ERROR: Game frame.\n"
           "   at: helper (res://addons/phantom_camera/foo.gd:10)\n"
           "   GDScript backtrace (most recent call first):\n"
           "       [0] helper (res://addons/phantom_camera/foo.gd:10)\n"
           "       [1] _ready (res://game/main.gd:4)\n")
    assert frontend_errors(mixed,True,True,addon)==['SCRIPT ERROR: Game frame.']
    parse_err=("Unloading addon: res://addons/phantom_camera/plugin.cfg\n"
               "ERROR: Parse Error: Unexpected token.\n"
               "   at: GDScript::reload (res://addons/phantom_camera/scripts/panel/updater/update_button.gd:62)\n")
    assert frontend_errors(parse_err,True,True,addon)

if __name__=='__main__':run(sys.argv[1])
