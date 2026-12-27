"""Native 4.8 canvas lighting, shadow and polygon comparison on a generated scene."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

HOME = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HOME / 'build'))
from cli import project_build
from source import STOCK, import_assets, invoke, toolcheck
BASE = HOME / 'compat/p6'
STEPS = [dict(name='start'),dict(name='open',tap=[24,24]),dict(name='again',tap=[24,24])]


def fixture(game):
    from PIL import Image
    game.mkdir()
    Image.new('RGB',(64,64),'white').save(game/'spot.png')
    Image.new('RGB',(32,24),(130,170,110)).save(game/'matte.png')
    Image.new('RGB',(32,24),(180,120,225)).save(game/'gloss.png')
    normal=Image.new('RGB',(32,24))
    normal.putdata([(205,128,230) if x<16 else (56,128,230) for _ in range(24) for x in range(32)])
    normal.save(game/'normal.png')
    tile = Image.new('RGB',(32,16))
    tile.putdata([(244,77,30) if x<16 else (45,180,225) for y in range(16) for x in range(32)])
    tile.save(game/'tile.png')
    (game/'project.godot').write_text('''config_version=5
[application]
config/name="Canvas light lab"
run/main_scene="res://main.tscn"
[display]
window/size/viewport_width=256
window/size/viewport_height=192
window/stretch/mode="canvas_items"
[rendering]
renderer/rendering_method="gl_compatibility"
textures/canvas_textures/default_texture_filter=0
environment/defaults/default_clear_color=Color(0,0,0,1)
''','utf8')
    (game/'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[ext_resource type="Texture2D" path="res://spot.png" id="2"]
[ext_resource type="Texture2D" path="res://tile.png" id="3"]
[ext_resource type="Texture2D" path="res://matte.png" id="4"]
[ext_resource type="Texture2D" path="res://normal.png" id="5"]
[ext_resource type="Texture2D" path="res://gloss.png" id="6"]
[sub_resource type="Shader" id="White"]
code = "shader_type canvas_item; void fragment() { COLOR=vec4(1.0); }"
[sub_resource type="ShaderMaterial" id="Solid"]
shader = SubResource("White")
[sub_resource type="CanvasTexture" id="Paint"]
diffuse_texture = ExtResource("4")
normal_texture = ExtResource("5")
specular_texture = ExtResource("6")
specular_color = Color(0.8,0.9,1,1)
specular_shininess = 0.35
texture_filter = 1
[sub_resource type="OccluderPolygon2D" id="Wall"]
closed = false
polygon = PackedVector2Array(0,-16,0,16)
[sub_resource type="OccluderPolygon2D" id="Roof"]
polygon = PackedVector2Array(0,0,52,0,52,6,0,6)
[sub_resource type="CanvasItemMaterial" id="Unshaded"]
light_mode = 1
[sub_resource type="CanvasItemMaterial" id="Only"]
light_mode = 2
[node name="Canvas" type="Node2D"]
script = ExtResource("1")
[node name="Ambient" type="CanvasModulate" parent="."]
color = Color(0.1,0.2,0.3,1)
[node name="Floor" type="Polygon2D" parent="."]
polygon = PackedVector2Array(0,0,256,0,256,128,0,128)
[node name="Window" type="PointLight2D" parent="."]
position = Vector2(64,48)
color = Color(1,0.25,0.125,1)
energy = 0.6
height = 24.0
texture = ExtResource("2")
texture_scale = 2.0
shadow_enabled = true
[node name="Sun" type="DirectionalLight2D" parent="."]
color = Color(0.1,0.4,1,1)
energy = 0.25
height = 0.35
shadow_enabled = true
max_distance = 256.0
[node name="Wall" type="LightOccluder2D" parent="."]
position = Vector2(88,48)
occluder = SubResource("Wall")
[node name="Roof" type="LightOccluder2D" parent="."]
position = Vector2(160,50)
occluder = SubResource("Roof")
[node name="Paint" type="Sprite2D" parent="."]
position = Vector2(36,28)
texture = SubResource("Paint")
[node name="LightOnly" type="Polygon2D" parent="."]
position = Vector2(134,8)
polygon = PackedVector2Array(0,0,20,0,20,20,0,20)
color = Color(0.6,0.1,0.3,1)
material = SubResource("Only")
[node name="Excluded" type="Polygon2D" parent="."]
material = SubResource("Solid")
light_mask = 2
position = Vector2(8,80)
polygon = PackedVector2Array(0,0,32,0,32,24,0,24)
[node name="Marker" type="Polygon2D" parent="."]
position = Vector2(48,80)
polygon = PackedVector2Array(0,0,32,0,32,24,0,24)
color = Color(0.2,0.8,0.4,1)
material = SubResource("Unshaded")
[node name="HUD" type="CanvasLayer" parent="."]
[node name="Tile" type="Polygon2D" parent="HUD"]
position = Vector2(4,134)
offset = Vector2(4,2)
texture = ExtResource("3")
texture_scale = Vector2(2,1)
polygon = PackedVector2Array(0,0,48,0,48,24,0,24)
uv = PackedVector2Array(0,0,16,0,16,16,0,16)
[node name="Faces" type="Polygon2D" parent="HUD"]
position = Vector2(72,136)
polygon = PackedVector2Array(0,0,32,0,32,24,0,24)
polygons = [PackedInt32Array(0,1,2),PackedInt32Array(2,3,0)]
vertex_colors = PackedColorArray(1,0,0,1, 0,1,0,1, 0,0,1,1, 0,1,1,1)
[node name="Border" type="Polygon2D" parent="HUD"]
position = Vector2(176,144)
invert_enabled = true
invert_border = 8.0
polygon = PackedVector2Array(0,0,16,0,16,16,0,16)
[node name="Patch" type="Sprite2D" parent="HUD"]
position = Vector2(226,148)
[node name="Follow" type="CanvasLayer" parent="."]
layer = 2
follow_viewport_enabled = true
follow_viewport_scale = 0.5
offset = Vector2(112,176)
[node name="Chip" type="Polygon2D" parent="Follow"]
polygon = PackedVector2Array(0,0,48,0,48,48,0,48)
color = Color(0.5,0.2,0.8,1)
''','utf8')
    (game/'main.gd').write_text('''extends Node2D
var trace: Array
var gradient: Gradient
var paint: CanvasTexture
var normal_layer: Texture2D
func _ready():
    var layer: CanvasLayer = $Follow
    var window: PointLight2D = $Window
    var wall: LightOccluder2D = $Wall
    var tile: Polygon2D = $HUD/Tile
    var patch: Sprite2D = $HUD/Patch
    gradient = Gradient.new()
    gradient.set_color(0, Color(1,0,0))
    gradient.set_color(1, Color(0,0,1))
    gradient.add_point(0.5, Color(0,1,0))
    var raster := GradientTexture2D.new()
    raster.set_width(36)
    raster.height = 24
    raster.gradient = gradient
    raster.fill_from = Vector2(0,0)
    raster.set_fill_to(Vector2(1,0))
    patch.texture = raster
    var curve := Curve.new()
    curve.add_point(Vector2(1,1))
    curve.add_point(Vector2(0,0))
    curve.set_point_left_mode(1, Curve.TANGENT_LINEAR)
    curve.set_point_right_mode(0, Curve.TANGENT_LINEAR)
    var blank := CanvasLayer.new()
    var poly := Polygon2D.new()
    var light := PointLight2D.new()
    var height := GradientTexture1D.new()
    var dust := CPUParticles2D.new()
    var slate := CanvasTexture.new()
    paint = $Paint.texture
    normal_layer = paint.get_normal_texture()
    slate.set_diffuse_texture(paint.get_diffuse_texture())
    trace = [layer.get_final_transform().origin.x, layer.get_final_transform().origin.y,
        window.get_energy(), window.is_shadow_enabled(), window.get_item_cull_mask(),
        wall.get_occluder_polygon().is_closed(), tile.get_offset().y, tile.get_texture_scale().x,
        gradient.sample(0.5).g, curve.sample_baked(0.25), raster.get_width(), blank.get_layer(),
        poly.get_invert_border(), light.get_z_range_min(), height.width, dust.get_amount(),
        slate.get_width(), slate.get_texture_repeat(), paint.get_specular_shininess(),
        paint.get_texture_filter(), normal_layer.get_width(), paint.get_specular_texture().get_height()]
    light.free()
    blank.free()
    poly.free()
    dust.free()

func _input(event: InputEvent):
    if event is InputEventScreenTouch and event.pressed:
        $Wall.visible = not $Wall.visible
        $Roof.visible = not $Roof.visible
        gradient.reverse()
        if $Wall.visible:
            paint.set_normal_texture(normal_layer)
        else:
            paint.normal_texture = null
''','utf8')


def check_images(root, native):
    from PIL import Image
    def pixels(folder,name):
        with Image.open(root/folder/(name+'.png')) as shot:
            assert shot.size == (256,192)
            return shot.convert('RGB')
    start = pixels('browser/images','start')
    changed = pixels('browser/images','open')
    assert start.tobytes() == pixels('browser/images','again').tobytes()
    points = [(60,40),(112,48),(180,85),(180,25),(24,90),(60,90),(15,150),(45,150),(96,144),
              (24,23),(32,32),(41,22),(47,32),(144,16),
              (83,155),(130,148),(172,148),(184,148),(212,144),(226,144),(240,144)]
    if native:
        for key in ('start','open','again'):
            stock,web = pixels('stock',key),pixels('browser/images',key)
            # GLES uses filtered cookie boundaries. Check the rest of the image
            # in addition to exact interior probes, allowing a 1% edge budget.
            a,b=stock.tobytes(),web.tobytes()
            different=sum(any(abs(a[i+j]-b[i+j])>3 for j in range(3)) for i in range(0,len(a),3))
            assert different<=stock.width*stock.height/100,(key,different)
            for point in points:
                reference,actual = stock.getpixel(point),web.getpixel(point)
                assert max(abs(x-y) for x,y in zip(reference,actual))<=3,(key,point,reference,actual)
    for point,rgb in [((60,40),(185,115,159)),((112,48),(32,77,140)),((180,85),(26,51,77)),
                      ((180,25),(32,77,140)),((60,90),(51,204,102)),((15,150),(244,77,30)),
                      ((45,150),(45,180,225)),((130,148),(128,51,204)),((172,148),(255,255,255)),
                      ((184,148),(0,0,0))]:
        actual=start.getpixel(point)
        assert max(abs(x-y) for x,y in zip(rgb,actual))<=3,(point,actual,rgb)
    assert changed.getpixel((112,48))[0] > 170 and changed.getpixel((180,85))[2] > 130
    assert start.getpixel((24,23))[0] > start.getpixel((47,32))[0]+40
    assert changed.getpixel((24,23)) == changed.getpixel((47,32))
    assert start.getpixel((212,144))[0] > 150 and changed.getpixel((212,144))[2] > 150
    print('PASS WebGL2 point and directional shadows, masks, light-only and unshaded materials, normal/specular maps, HUD, meshes and live gradient')


def trim(root):
    from PIL import Image
    game=root/'basic'
    game.mkdir()
    (game/'project.godot').write_bytes((root/'game/project.godot').read_bytes())
    scene='''[gd_scene format=3]
[sub_resource type="CanvasItemMaterial" id="Only"]
light_mode = 2
[node name="Main" type="Node2D"]
[node name="Light" type="CanvasModulate" parent="."]
color = Color(0.2,0.1,0.4,1)
[node name="Base" type="Polygon2D" parent="."]
polygon = PackedVector2Array(0,0,128,0,128,64,0,64)
[node name="LightOnly" type="Polygon2D" parent="."]
position = Vector2(140,0)
polygon = PackedVector2Array(0,0,96,0,96,64,0,64)
material = SubResource("Only")
'''
    day='''[node name="Sun" type="DirectionalLight2D" parent="."]
energy = 0.5
color = Color(0.4,0.6,0.2,1)
'''
    jobs=[]
    for name,renderer,extra in [('ambient','canvas2d',''),('day','webgl2',day),('shader','webgl2','')]:
        out=root/name
        source=scene+extra
        if name=='shader':
            source=source.replace('[node name="Main"', '''[sub_resource type="Shader" id="White"]
code = "shader_type canvas_item; void fragment() { COLOR=vec4(1.0); }"
[sub_resource type="ShaderMaterial" id="Solid"]
shader = SubResource("White")
[node name="Main"''').replace('[node name="LightOnly"','material = SubResource("Solid")\n[node name="LightOnly"')
        (game/'main.tscn').write_text(source,'utf8')
        result=project_build(game,out,'browser',renderer=renderer)
        assert result['status']=='built',result['issues']
        unused={'dist/light-shadows.js','dist/canvas-texture.js','dist/canvas-normal.js',
                'dist/gradient-texture.js','dist/gpu-particles.js'}
        if name=='ambient':unused.update(['dist/shader.js','dist/effects.js'])
        assert not set(result['modules']).intersection(unused),result['modules']
        source=(out/'payload/game.js').read_text('utf8')
        for symbol in ('gmBlockers','gmNormal','get_invert_border','get_final_transform'):
            assert symbol not in source,(name,symbol)
        if name!='day':assert 'gmPower' not in source
        jobs.append(dict(root=str(out/'payload'),dest=str(out/'images'),width=256,height=192,steps=[dict(name='start')]))
    (root/'simple.json').write_text(json.dumps(jobs),'utf8')
    subprocess.run(['node',BASE/'canvas.cjs',root/'simple.json'],cwd=HOME,check=True,timeout=90)
    for name,rgb in [('ambient',(51,26,102)),('day',(102,102,128)),('shader',(51,26,102))]:
        with Image.open(root/name/'images/start.png') as img:
            actual=img.getpixel((32,32))
            assert max(abs(a-b) for a,b in zip(actual,rgb))<=1,(name,actual,rgb)
            assert (sum(img.getpixel((160,32))[:3])==0)==(name!='day')
    print('PASS Canvas2D ambient and unshadowed WebGL2 light-only drawing without optional shadow, normal or mesh code')


def run(root,chrome=False,mini=False,native=False):
    toolcheck()
    game=root/'game'
    fixture(game)
    import_assets(game,root/'profile',None)
    oracle=root/'oracle.gd'
    oracle.write_text('''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var scene=load("res://main.tscn").instantiate()
    root.add_child(scene)
    print("LIGHTS=",JSON.stringify(scene.trace))
    quit()
''','utf8')
    log=invoke(STOCK,game,root/'profile',['--script',str(oracle),'--quit-after','5'])
    trace=json.loads(next(line[7:] for line in log.splitlines() if line.startswith('LIGHTS=')))
    assert len(trace)==22,log
    (root/'oracle.json').write_text(json.dumps(trace),'utf8')
    for target in ['module']+(['browser'] if chrome or mini or native else [])+(['wechat','douyin','taptap'] if mini else []):
        out=root/target
        result=project_build(game,out,target,renderer='webgl2')
        assert result['status']=='built',result['issues']
        assert {'canvas_modulate','lights','light_shadows','polygon_mesh','gradient_texture','layer_transform',
                'canvas_texture','canvas_normals'}.issubset(result['features']),result['features']
        assert not result['modules'].get('dist/gpu-particles.js')
        assert result['modules'].get('dist/light-shadows.js')
        if target=='module':
            subprocess.run(['node',HOME/'tests/canvas_lights.mjs',out/'payload/game.mjs',root/'oracle.json'],cwd=HOME,check=True)
        if target=='browser':
            jobs=[dict(root=str(out/'payload'),dest=str(out/'images'),width=256,height=192,steps=STEPS)]
            (root/'jobs.json').write_text(json.dumps(jobs),'utf8')
            subprocess.run(['node',BASE/'canvas.cjs',root/'jobs.json'],cwd=HOME,check=True,timeout=90)
            if native:
                sys.path.insert(0,str(BASE))
                import canvas
                canvas.native(game,root/'stock',[256,192],STEPS)
            check_images(root,native)
        print('PASS',target,'light export and unused particle module elimination')
    for label,disabled,renderer,issue in [('disabled',['light_shadows'],'webgl2','MODULE_DISABLED'),
                                          ('canvas',[],'canvas2d','LIGHT_RENDERER')]:
        result=project_build(game,root/label,'browser',disabled=disabled,renderer=renderer)
        assert result['status']=='blocked' and any(i['code']==issue for i in result['issues']),result['issues']
    print('PASS disabled shadows and unsupported Canvas2D light renderer rejected')
    if chrome or mini or native:
        trim(root)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    parser.add_argument('--mini',action='store_true')
    parser.add_argument('--native-window',action='store_true')
    args=parser.parse_args()
    work=HOME/'.work'
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='canvas-lights-',dir=work) as temp:
        run(Path(temp),args.chrome,args.mini,args.native_window)
