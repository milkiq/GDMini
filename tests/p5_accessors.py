"""Exercise typed public property/method pairs through the ordinary 4.8 compiler.

The caller alone knows which cases run. The fixture exports conventional, statically
typed GDScript calls. Neither the generated game nor the runtime needs reflection.
"""
from pathlib import Path
import json
import tempfile
from p5_shared import TESTS, HOME, sys, compile_case, oracle, replay, compare, read, save
from source import PIN, API
from registry import manifests

# Non-default inputs valid for the advertised profiles. Use a fresh receiver
# per field to avoid dependence on ordering, running a live scene or a clock.
SPRITE=dict(centered=False,offset=[2.5,-3.25],flip_h=True,flip_v=True)
AUDIO=dict(volume_db=-6.0,volume_linear=.5,pitch_scale=1.25,max_polyphony=3,
           autoplay=True,stream_paused=True,playing=False,bus='Master')
FIELDS={
    'AudioStreamPlayer':AUDIO,
    'AudioStreamPlayer2D':dict(**AUDIO,attenuation=1.5,max_distance=640.0,panning_strength=.5),
    'Sprite2D':dict(**SPRITE,hframes=3,vframes=2,frame=0,frame_coords=[0,0],
                    region_enabled=True,region_rect=[1,2,6,7],region_filter_clip_enabled=True),
    'AnimatedSprite2D':dict(**SPRITE,frame=0,frame_progress=.75,speed_scale=1.5,autoplay='idle'),
    'CPUParticles2D':dict(emitting=False,amount=3,lifetime=2,one_shot=True,preprocess=.25,
             speed_scale=2,explosiveness=.5,randomness=.125,use_fixed_seed=True,seed=1234,
             lifetime_randomness=.25,fixed_fps=30,fract_delta=False,local_coords=True,draw_order=1,
             direction=[0,-1],spread=30,gravity=[4,17],color=[.25,.5,1,.75]),
    'CharacterBody2D':dict(velocity=[5,-2],motion_mode=1,up_direction=[-1,0],
             slide_on_ceiling=False,max_slides=6,wall_min_slide_angle=.125,floor_stop_on_slope=False,
             floor_constant_speed=True,floor_block_on_wall=False,floor_max_angle=.625,
             floor_snap_length=1.5,safe_margin=.5),
    'AnimationNodeBlendSpace1D':dict(min_space=-4.0,max_space=3.5,snap=.25,value_label="moves"),
    'AnimationNodeBlendSpace2D':dict(min_space=[-3,-5],max_space=[4,6],snap=[.25,.125],
             x_label="horizontal",y_label="vertical"),
    'AnimationNodeBlendTree':dict(graph_offset=[6,12]),
    'AnimationNodeAnimation':dict(use_custom_timeline=True,timeline_length=2.5,
             stretch_time_scale=False,start_offset=.25,loop_mode=1),
    'AnimationNodeOneShot':dict(mix_mode=1,fadein_time=.375,fadeout_time=.25,
             break_loop_at_end=True,abort_on_reset=True,autorestart=True,autorestart_delay=.75,
             autorestart_random_delay=.3125),
    'CanvasItemMaterial':dict(blend_mode=1),
    'CanvasItem':dict(use_parent_material=True),
    'Control':dict(size_flags_horizontal=3,size_flags_vertical=3,size_flags_stretch_ratio=2.0),
    'BoxContainer':dict(alignment=2,reverse_sort=True),
    'BaseButton':dict(disabled=True,toggle_mode=True,action_mode=0,button_pressed=False),
    'Button':dict(flat=True,alignment=2),
    'Label':dict(horizontal_alignment=1,vertical_alignment=2),
    'LinkButton':dict(text='Help',underline=2,uri='https://example.org/help',
                      text_overrun_behavior=1,ellipsis_char='!',text_direction=1,language='fr'),
    'SpinBox':dict(alignment=2,editable=False,update_on_text_changed=True,custom_arrow_step=2.5,
                   custom_arrow_round=True,select_all_on_focus=True,prefix='HP',suffix='xp'),
    'NavigationLink2D':dict(enabled=False,bidirectional=False,navigation_layers=5,
                           start_position=[3,5],end_position=[7,11],enter_cost=1.5,travel_cost=2.25),
    'VisibleOnScreenNotifier2D':dict(rect=[-12,-9,33,16],show_rect=False),
    'RemoteTransform2D':dict(use_global_coordinates=False,update_position=False,update_rotation=False,update_scale=False),
    'Translation':dict(locale='fr-FR',plural_rules_override='nplurals=2; plural=(n > 1);'),
    'InputEventGesture':dict(position=[12,15.25]),
    'InputEventPanGesture':dict(delta=[-1.25,3]),
    'InputEventMagnifyGesture':dict(factor=1.75),
    'TextureRect':dict(flip_h=True,flip_v=True,expand_mode=1,stretch_mode=5),
    'TileMapLayer':dict(enabled=False,rendering_quadrant_size=8,collision_enabled=False),
    'AnimationPlayer':dict(autoplay='walk',speed_scale=1.75),
    'AnimationMixer':dict(active=False,callback_mode_process=2),
    'AStarGrid2D':dict(region=[-2,-3,10,6],offset=[-2,1.5],cell_size=[4,6],
                       diagonal_mode=1,default_compute_heuristic=2,default_estimate_heuristic=1),
}
CONCRETE={'BaseButton':'Button','CanvasItem':'Node2D','BoxContainer':'HBoxContainer','AnimationMixer':'AnimationPlayer',
          'InputEventGesture':'InputEventPanGesture'}


def script():
    native={c['name']:c for c in read(API)['classes']}
    specs={n:c for m in manifests().values() for n,c in m['types'].items()}
    source=['extends Node']
    cases=[]
    for owner,fields in FIELDS.items():
        desc=specs[owner]
        methods=desc.get('methods','').split()
        props={a['name']:a for a in native[owner].get('properties',[])}
        for key,value in fields.items():
            item=props[key]
            kind=item['type']
            stem='test_'+str(len(cases))
            spec=dict(owner=owner,receiver=CONCRETE.get(owner,owner),key=key,id=stem,
                      value=value,type=kind,skip_initial=(key=='seed'))
            assert key in desc['properties'].split(),(owner,key)
            if item.get('getter') in methods:spec['get']=item['getter']
            if item.get('setter') in methods:spec['set']=item['setter']
            sample=json.dumps(value,ensure_ascii=False)
            if isinstance(value,list):sample=kind+'('+sample[1:-1]+')'
            if kind=='StringName':sample='&'+sample
            # Use native GDScript constants. The compiler may select a typed
            # call, a property access or an implicit conversion.
            source.extend([f'func {stem}_read(obj: {owner}):',f'    return obj.{key}',
                           f'func {stem}_write(obj: {owner}):',f'    obj.{key} = {sample}'])
            if 'get' in spec:source.extend([f'func {stem}_get(obj: {owner}):',f"    return obj.{spec['get']}()"])
            if 'set' in spec:source.extend([f'func {stem}_set(obj: {owner}):',f"    obj.{spec['set']}({sample})"])
            cases.append(spec)
    return '\n'.join(source)+'\n',cases


DRIVER="""
extends SceneTree
func encode(v):
    if v is Vector2 or v is Vector2i: return [v.x,v.y]
    if v is Rect2 or v is Rect2i: return [v.position.x,v.position.y,v.size.x,v.size.y]
    if v is Color: return [v.r,v.g,v.b,v.a]
    if v is StringName: return str(v)
    return v
func observe(n,o,spec):
    var values = [encode(n.call(spec.id+"_read",o))]
    if spec.has("get"): values.append(encode(n.call(spec.id+"_get",o)))
    return values
func _initialize():
    var n=load("res://main.tscn").instantiate()
    var results={}
    var tests=JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
    for spec in tests:
        var entry={}
        for action in ["initial","write","set"]:
            if (action=="initial" and spec.skip_initial) or (action=="set" and not spec.has("set")): continue
            var obj=ClassDB.instantiate(spec.receiver)
            if action!="initial": n.call(spec.id+"_"+action,obj)
            entry[action]=observe(n,obj,spec)
            if obj is Node: obj.free()
        results[spec.owner+"."+spec.key]=entry
    n.free()
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(results,"",true,true))
    quit()
"""
REPLAY="""
import * as api from '@gdmini/engine2d'
import {readFileSync} from 'node:fs'
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root)
const encode=v=>v?.position&&v?.size?[v.position.x,v.position.y,v.size.x,v.size.y]:
  v?.x!==undefined?[v.x,v.y]:v?.r!==undefined?[v.r,v.g,v.b,v.a]:v
const results={}
for(const s of JSON.parse(readFileSync(process.argv[1],'utf8'))){
 const row=results[s.owner+'.'+s.key]={}
 for(const action of ['initial','write','set']){
   if((action==='initial'&&s.skip_initial)||(action==='set'&&!s.set))continue
   try{
     const receiver=new api[s.receiver]()
     if(action!=='initial')n[s.id+'_'+action](receiver)
     const values=row[action]=[encode(n[s.id+'_read'](receiver))]
     if(s.get)values.push(encode(n[s.id+'_get'](receiver)))
   }catch(error){row[action]={error:String(error)}}
 }
}
console.log(JSON.stringify(results))
"""


def run(out):
    source,cases=script()
    with tempfile.TemporaryDirectory(dir=HOME/'.work') as d:
        src=Path(d)
        (src/'project.godot').write_text('config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n','utf8')
        (src/'main.tscn').write_text('[gd_scene format=3]\n[ext_resource type="Script" path="res://driver.gd" id="1"]\n[node name="Driver" type="Node"]\nscript = ExtResource("1")\n','utf8')
        (src/'driver.gd').write_text(source,'utf8')
        save(src/'cases.json',cases)
        module,ir,raw,trace=compile_case(src,out)
        expected=oracle(src,DRIVER)
        got=replay(module,REPLAY,[src/'cases.json'])
    save(out/'cases.json',cases)
    save(out/'stock.json',expected)
    save(out/'js.json',got)
    assert got.keys()==expected.keys()
    mismatch={}
    for key in got:
        try:compare(got[key],expected[key],tolerance=1e-6)
        except AssertionError:mismatch[key]=[expected[key],got[key]]
    save(out/'diff.json',mismatch)
    assert not mismatch, list(mismatch)
    bound=sorted({b['owner']+'.'+b['name'] for b in ir['bindings'].values()})
    report=dict(status='passed',reference=PIN['editor_version'],fields=len(cases),owners=len(FIELDS),
                checks=sum(len(v) for c in got.values() for v in c.values()),bindings=bound)
    save(out/'summary.json',report)
    print('PASS typed getters and setters',len(bound),report['checks'],'checks')


if __name__=='__main__':
    run(Path(sys.argv[1]).resolve())
