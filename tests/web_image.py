"""Pixel-for-pixel stock Godot reference and live ImageTexture uploads."""
import argparse
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import shutil
import subprocess
from p5_shared import HOME, TESTS, build_payload, compare, compile_case, link, oracle, replay
from source import Unsupported

PROJECT="""config_version=5
[application]
run/main_scene="res://view.tscn"
[display]
window/size/viewport_width=256
window/size/viewport_height=160
[rendering]
textures/canvas_textures/default_texture_filter=0
environment/defaults/default_clear_color=Color(0,0,0,1)
"""
SCENE="""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[ext_resource type="Texture2D" path="res://contrast.png" id="2"]
[node name="Root" type="Node2D"]
script = ExtResource("1")
[node name="Live" type="Sprite2D" parent="."]
position = Vector2(8, 8)
scale = Vector2(32,32)
centered = false
[node name="Cropped" type="Sprite2D" parent="."]
position = Vector2(152,8)
scale = Vector2(32,32)
centered = false
region_enabled = true
region_rect = Rect2(1, 0, 2, 2)
[node name="Original" type="Sprite2D" parent="."]
texture = ExtResource("2")
position = Vector2(8,112)
centered = false
[node name="Update" type="Button" parent="."]
offset_left = 140.0
offset_top = 112.0
offset_right = 240.0
offset_bottom = 150.0
"""
SCRIPT="""extends Node2D

var live: ImageTexture
var updates := 0

func pattern() -> Image:
    var img := Image.create_empty(4,3,false,Image.FORMAT_RGBA8)
    img.fill(Color(1,0,0,1))
    img.fill_rect(Rect2i(1,0,2,2),Color(0,1,0,1))
    img.set_pixelv(Vector2i(2,0),Color(0,0,1,1))
    img.set_pixel(0,1,Color(0,0,0,0))
    return img

func _ready():
    var img := pattern()
    live = ImageTexture.create_from_image(img)
    live.changed.connect(changed)
    var sprite: Sprite2D = $Live
    sprite.texture = live
    var small: Sprite2D = $Cropped
    small.texture = live
    var button: Button = $Update
    button.pressed.connect(repaint)
    img.fill(Color(1,0,1,1))

func changed():
    updates += 1

func repaint():
    var img := live.get_image()
    img.set_pixel(1,0,Color(1,1,0,1))
    img.set_pixel(2,0,Color(1,0,1,1))
    img.set_pixel(3,2,Color(0,1,1,0.5))
    live.update(img)
    var original: Sprite2D = $Original
    var pixels := original.texture.get_image()
    var point := pixels.get_pixel(1,1)
    print("uploaded ",updates," ",pixels.get_width()," ",point.r)

func snapshot(img: Image):
    var box := img.get_used_rect()
    var size := img.get_size()
    return [size.x,size.y,img.get_format(),img.is_empty(),img.get_data_size(),img.has_mipmaps(),
        img.get_mipmap_count(),img.is_invisible(),img.detect_alpha(),img.detect_used_channels(),
        box.position.x,box.position.y,box.size.x,box.size.y,img.get_data()]

func exercise():
    var rows = []
    var img := pattern()
    rows.append(snapshot(img))
    var paint := Image.create(3,2,false,Image.FORMAT_RGBA8)
    paint.fill(Color(0.21,0.51,0.8,0.36))
    paint.fill_rect(Rect2i(-1,-1,2,2),Color(0,0,0,0))
    rows.append(snapshot(paint))
    var mask := Image.new()
    mask.copy_from(paint)
    mask.set_pixel(1,1,Color(0,0,0,0))
    img.blit_rect(paint,Rect2i(-1,0,5,3),Vector2i(-2,1))
    rows.append(snapshot(img))
    img.blend_rect(paint,Rect2i(0,0,3,2),Vector2i(0,-1))
    rows.append(snapshot(img))
    img.blit_rect_mask(paint,mask,Rect2i(0,0,3,2),Vector2i(0,1))
    rows.append(snapshot(img))
    img.blend_rect_mask(paint,mask,Rect2i(0,0,3,2),Vector2i(2,0))
    rows.append(snapshot(img))
    var copy := img.get_region(Rect2i(-1,-1,4,3))
    rows.append(snapshot(copy))
    copy.crop(5,4)
    copy.rotate_90(CLOCKWISE)
    copy.flip_x()
    rows.append(snapshot(copy))
    copy.flip_y()
    copy.rotate_180()
    copy.rotate_90(COUNTERCLOCKWISE)
    rows.append(snapshot(copy))
    copy.fix_alpha_edges()
    rows.append(snapshot(copy))
    copy.premultiply_alpha()
    rows.append(snapshot(copy))
    copy.adjust_bcs(0.6,1.3,0.25)
    rows.append(snapshot(copy))
    copy.srgb_to_linear()
    rows.append(snapshot(copy))
    copy.linear_to_srgb()
    rows.append(snapshot(copy))
    var stored := img.get_data()
    copy.set_data(4,3,false,Image.FORMAT_RGBA8,stored)
    stored[0] = 9
    rows.append(snapshot(copy))
    var another := Image.create_from_data(4,3,false,Image.FORMAT_RGBA8,stored)
    rows.append(snapshot(another))
    copy.generate_mipmaps()
    rows.append(snapshot(copy))
    rows.append([copy.get_mipmap_offset(1),copy.get_mipmap_offset(2)])
    copy.shrink_x2()
    rows.append(snapshot(copy))
    copy.clear_mipmaps()
    rows.append(snapshot(copy))
    copy.resize_to_po2(true,Image.INTERPOLATE_NEAREST)
    rows.append(snapshot(copy))
    return rows

func channels(fmt: Image.Format):
    var img := Image.create_empty(2,1,false,fmt)
    img.fill(Color(0.33,0.5,0.85,0.2))
    img.set_pixel(1,0,Color(1.2,-0.25,0.4,1))
    var before := img.get_data()
    var color := img.get_pixelv(Vector2i(0,0))
    img.convert(Image.FORMAT_RGBA8)
    var rgba := img.get_data()
    img.convert(Image.FORMAT_LA8)
    return [before,[color.r,color.g,color.b,color.a],rgba,img.get_data()]

func scale_test(mode: Image.Interpolation):
    var img := pattern()
    img.resize(7,5,mode)
    var large := img.get_data()
    img.resize(3,2,mode)
    return [large,img.get_data()]

func texture_state():
    return [live.get_width(),live.get_height(),live.get_format(),live.has_alpha(),live.has_mipmaps(),live.get_mipmap_count(),updates]
"""

NATIVE="""extends SceneTree

func unpack(data):
    if data is PackedByteArray:
        return Array(data)
    if data is Array:
        return data.map(unpack)
    return data

func _initialize():
    go.call_deferred()

func go():
    var page=load("res://view.tscn").instantiate()
    root.add_child(page)
    var rows=[page.exercise(),page.texture_state()]
    for fmt in range(16):
        rows.append(page.channels(fmt))
    for mode in range(5):
        rows.append(page.scale_test(mode))
    var tex=page.get_node("Original").texture
    var point=tex.get_image().get_pixel(1,1)
    rows.append([tex.get_width(),tex.get_height(),tex.get_format(),point.r])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(unpack(rows),"",true,true))
    quit()
"""
JS="""
const game=pkg.createGame(),page=pkg.entryNode(game.tree.root)
const rows=[page.exercise(),page.texture_state()]
for(let i=0;i<16;i++)rows.push(page.channels(i))
for(let i=0;i<5;i++)rows.push(page.scale_test(i))
const original=page.get_node('Original').texture
rows.push([original.get_width(),original.get_height(),original.get_format()])
console.log(JSON.stringify(rows))
"""


def write(project):
    project.mkdir(exist_ok=True)
    for name,body in [('project.godot',PROJECT),('view.tscn',SCENE),('view.gd',SCRIPT)]:
        (project/name).write_text(body,'utf-8')
    shutil.copyfile(TESTS/'fixtures/filter/contrast.png',project/'contrast.png')

def run(work,chrome):
    project=work/'project'
    write(project)
    module,ir,raw,events=compile_case(project,work/'out')
    assert {'image','image_texture','resource_changed'}<={f['id'] for f in ir['features']}
    expected=oracle(project,NATIVE)
    # A module without a DisplaySize.readPixels callback can still read
    # ImageTexture snapshots. The browser below also reads an imported PNG.
    point=expected[-1].pop()
    compare(replay(module,JS),expected,tolerance=1e-6)
    for index,bad,code in [(0,'-1','IMAGE_SIZE'),(1,'16385','IMAGE_SIZE'),(3,'17','IMAGE_FORMAT')]:
        trace=deepcopy(events)
        body=next(fn['events'] for fn in trace if fn['events'][0].get('function_name')=='pattern')
        create=next(e for e in body if e.get('method',{}).get('name')=='create_empty')
        slot=create['arguments'][index]['i']
        next(e for e in body if e.get('out')==slot and 'constant' in e)['constant']['v']=bad
        try:
            issues=link(project,deepcopy(raw),trace)[2]
        except Unsupported as error:
            issues=[error.issue]
        assert any(issue['code']==code for issue in issues),(code,issues)
    if chrome:
        ir,files,issues=link(project,deepcopy(raw),events)
        assert not issues,issues
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-image-browser.cjs',work,str(point)],cwd=HOME,check=True,timeout=90)
    print('PASS native Image operations, 16 storage formats, 5 interpolators, ImageTexture and 3 invalid literals')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-image-',dir=base) as tmp:
        run(Path(tmp),parser.parse_args().chrome)
