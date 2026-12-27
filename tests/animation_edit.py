"""A stock 4.8 movie assembled by GDScript and replayed as a minified WebGL2 game."""
from copy import deepcopy
import os
import shutil
import tempfile

from p5_shared import HOME, TESTS, Path, build_payload, compare, extract, link, oracle, read, replay
from source import STOCK, Unsupported, invoke, stage, toolcheck

BANK = '''[gd_resource type="AnimationLibrary" format=3]

[sub_resource type="Animation" id="bounce"]
length = 0.5
loop_mode = 2
markers = [{"name": &"turn", "time": 0.25, "color": Color(1,0.5,0.25,1)}]
tracks/0/type = "value"
tracks/0/path = NodePath(".:scale:x")
tracks/0/keys = {"times": PackedFloat32Array(0,0.5), "transitions": PackedFloat32Array(1,1), "update": 0, "values": [1.0,2.0]}

[resource]
_data = {&"bounce": SubResource("bounce")}
'''

SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[ext_resource type="AnimationLibrary" path="res://bank.tres" id="2"]

[sub_resource type="Animation" id="intro"]
length = 1.0
step = 0.125
markers = [{"name": &"cue", "time": 0.125, "color": Color(0.5,0.25,0.75,1)}, {"name": &"cut", "time": 0.75}]
tracks/0/type = "value"
tracks/0/path = NodePath(".:position:y")
tracks/0/imported = true
tracks/0/enabled = false
tracks/0/keys = {"times": PackedFloat32Array(0,1), "transitions": PackedFloat32Array(1,1), "update": 0, "values": [10.0,30.0]}
tracks/1/type = "value"
tracks/1/path = NodePath(".:scale:y")
tracks/1/keys = {"times": PackedFloat32Array(), "transitions": PackedFloat32Array(), "update": 0, "values": []}
tracks/2/type = "value"
tracks/2/path = NodePath(".:position:x")
tracks/2/interp = 2
tracks/2/loop_wrap = false
tracks/2/keys = {"times": PackedFloat32Array(0,0.25,0.75,1), "transitions": PackedFloat32Array(1,1,1,1), "update": 0, "values": [0.0,25.0,-10.0,20.0]}

[sub_resource type="Animation" id="exit"]
tracks/0/type = "value"
tracks/0/path = NodePath(".:position:x")
tracks/0/keys = {"times": PackedFloat32Array(0,1), "transitions": PackedFloat32Array(1,1), "update": 0, "values": [80.0,120.0]}

[sub_resource type="AnimationLibrary" id="book"]
_data = {&"intro": SubResource("intro"), &"exit": SubResource("exit")}

[node name="Stage" type="Node2D"]
script = ExtResource("1")

[node name="Clock" type="AnimationPlayer" parent="."]
libraries/ = SubResource("book")
libraries/fx = ExtResource("2")
next/intro = &"exit"
blend_times = [&"intro", &"exit", 0.375]
callback_mode_process = 2
playback_default_blend_time = 0.125
'''

SCRIPT = '''extends Node2D
var events := []
var ticks := 0

func record_added(name: StringName):
    events.append(["added", name])

func record_changed(name: StringName):
    events.append(["changed", name])

func record_renamed(old_name: StringName, new_name: StringName):
    events.append(["renamed", old_name, new_name])

func record_removed(name: StringName):
    events.append(["removed", name])

func record_list():
    events.append(["list"])

func book_props():
    events.append(["book props"])

func player_props():
    events.append(["player props"])

func tick(value: int):
    ticks = ticks * 10 + value

func state(p: AnimationPlayer) -> Array:
    return [p.current_animation,p.assigned_animation,p.is_playing(),p.is_animation_active(),
            p.current_animation_position,p.current_animation_length,p.has_section(),
            p.get_section_start_time(),p.get_section_end_time(),p.get_playing_speed(),
            p.get_queue(),position,scale,ticks]

func authored() -> Array:
    var p: AnimationPlayer = $Clock
    var a := p.get_animation(&"intro")
    var rows := [[a.length,a.step,a.loop_mode,a.get_marker_names(),a.get_marker_color(&"cue"),
            a.get_track_count(),a.track_is_imported(0),a.track_is_enabled(0),a.track_get_key_count(1),
            a.track_get_interpolation_type(2),a.track_get_interpolation_loop_wrap(2),
            p.animation_get_next(&"intro"),p.get_blend_time(&"intro",&"exit"),p.playback_default_blend_time]]
    p.play_section_with_markers(&"intro",&"cue",&"cut")
    p.advance(0.125)
    rows.append(state(p))
    a.track_set_enabled(0,true)
    a.track_insert_key(1,0.0,1.0)
    a.track_insert_key(1,1.0,3.0)
    p.advance(0.125)
    rows.append(state(p))
    p.advance(0.375)
    rows.append(state(p))
    p.advance(0.125)
    rows.append(state(p))
    p.advance(0.125)
    rows.append(state(p))
    p.advance(0.125)
    rows.append(state(p))
    p.advance(0.125)
    rows.append(state(p))
    p.stop(true)
    var bank: AnimationLibrary = preload("res://bank.tres")
    var bounce := bank.get_animation(&"bounce")
    rows.append([p.get_animation_library(&"fx")==bank,p.get_animation(&"fx/bounce")==bounce,
            bounce.length,bounce.loop_mode,bounce.get_marker_color(&"turn")])
    p.play(&"fx/bounce")
    p.advance(0.625)
    rows.append(state(p))
    bounce.track_set_key_value(0,1,3.0)
    p.advance(0.125)
    rows.append(state(p))
    p.stop()
    return rows

func edit() -> Array:
    var a := Animation.new()
    var b := Animation.new()
    var rows := [[a.length,a.loop_mode,a.step,a.get_track_count(),a.capture_included]]
    a.length = 2.0
    a.step = 0.25
    a.loop_mode = Animation.LOOP_LINEAR
    var idx := a.add_track(Animation.TYPE_VALUE)
    a.track_set_path(idx,^".:position:x")
    var j := a.track_insert_key(idx,1.5,7.0,2.0)
    var k := a.track_insert_key(idx,0.25,1.0)
    var l := a.track_insert_key(idx,1.0,-2.0)
    var m := a.track_insert_key(idx,1.500001,6.0,0.5)
    rows.append([idx,j,k,l,m,a.track_get_key_count(0),a.track_get_key_time(0,2),
            a.track_get_key_transition(0,2),a.track_get_type(0),a.track_get_path(0),a.find_track(^".:position:x",Animation.TYPE_VALUE)])
    rows.append([a.track_find_key(0,0.5),a.track_find_key(0,0.5,Animation.FIND_MODE_NEAREST,false,true),
            a.track_find_key(0,1.5,Animation.FIND_MODE_EXACT),a.track_find_key(0,1.5,Animation.FIND_MODE_APPROX),
            a.track_find_key(0,0.125),a.value_track_interpolate(0,0.125),a.value_track_interpolate(0,1.875)])
    a.track_set_key_time(0,1,0.125)
    a.track_set_key_value(0,1,5.0)
    a.track_set_key_transition(0,1,-2.0)
    a.track_set_imported(0,true)
    a.track_set_interpolation_loop_wrap(0,false)
    a.copy_track(0,b)
    a.track_remove_key_at_time(0,0.25)
    a.track_remove_key(0,1)
    rows.append([a.track_get_key_count(0),b.track_get_key_count(0),b.track_get_key_value(0,1),
            b.track_get_key_transition(0,1),b.track_is_imported(0),b.track_get_interpolation_loop_wrap(0)])
    a.add_track(Animation.TYPE_BEZIER,0)
    a.track_move_up(0)
    a.track_move_down(1)
    a.track_move_to(0,2)
    a.track_swap(0,1)
    a.bezier_track_insert_key(0,0.0,2.0,Vector2(1,2),Vector2(0.25,4))
    a.bezier_track_insert_key(0,1.0,10.0,Vector2(-0.25,-1),Vector2(-1,2))
    a.bezier_track_set_key_out_handle(0,0,Vector2(0.375,3))
    a.bezier_track_set_key_in_handle(0,1,Vector2(-0.125,1))
    a.bezier_track_set_key_value(0,1,9.0)
    rows.append([a.track_get_type(0),a.track_get_key_value(0,0),a.bezier_track_get_key_value(0,1),
            a.bezier_track_get_key_in_handle(0,1),a.bezier_track_get_key_out_handle(0,1),a.bezier_track_interpolate(0,0.375)])
    a.add_marker(&"end",1.25)
    a.add_marker(&"start",0.25)
    a.add_marker(&"mid",0.75)
    a.set_marker_color(&"start",Color(0.5,0.125,1,0.75))
    a.add_marker(&"replace",0.75)
    rows.append([a.get_marker_names(),a.get_marker_color(&"start"),a.get_marker_at_time(0.75),a.get_prev_marker(0.75),
            a.get_next_marker(0.75),a.get_marker_time(&"end"),a.has_marker(&"mid"),a.get_marker_color(&"replace")])
    a.remove_marker(&"replace")
    var copied := a.duplicate() as Animation
    copied.bezier_track_set_key_value(0,1,40.0)
    copied.remove_marker(&"start")
    rows.append([copied.get_marker_names(),a.get_marker_names(),copied.step,
            copied.bezier_track_get_key_value(0,1),a.bezier_track_get_key_value(0,1)])
    a.remove_track(0)
    a.clear()
    rows.append([a.length,a.loop_mode,a.step,a.get_track_count(),a.get_marker_names()])
    a.add_marker(&"hit",0.375)
    a.add_marker(&"hit",0.5)
    rows.append([a.get_marker_time(&"hit"),a.get_marker_names()])
    a.remove_marker(&"hit")
    a.set_marker_color(&"absent",Color(1,0,0))
    rows.append([a.has_marker(&"hit"),a.get_marker_names(),a.has_marker(&"absent"),a.get_marker_color(&"absent")])
    return rows

func runtime() -> Array:
    var p := AnimationPlayer.new()
    p.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    p.callback_mode_method = AnimationMixer.ANIMATION_CALLBACK_MODE_METHOD_IMMEDIATE
    add_child(p)
    var book := AnimationLibrary.new()
    p.animation_list_changed.connect(record_list)
    book.property_list_changed.connect(book_props)
    p.property_list_changed.connect(player_props)
    p.playback_auto_capture = false
    p.set_auto_capture(true)
    book.animation_added.connect(record_added)
    book.animation_changed.connect(record_changed)
    book.animation_renamed.connect(record_renamed)
    book.animation_removed.connect(record_removed)
    var rows := []
    rows.append([p.add_animation_library(&"run",book),p.get_animation_library_list()])
    var a := Animation.new()
    var track := a.add_track(Animation.TYPE_VALUE)
    a.track_set_path(track,^".:position:x")
    a.track_insert_key(track,0.0,0.0)
    a.track_insert_key(track,1.0,10.0)
    var methods := a.add_track(Animation.TYPE_METHOD)
    a.track_set_path(methods,^".")
    a.track_insert_key(methods,0.25,{"method": &"tick","args":[2]})
    a.track_insert_key(methods,0.5,{"method": &"tick","args":[4]})
    a.track_set_key_value(methods,1,{"args":[5]})
    var b := Animation.new()
    a.copy_track(track,b)
    b.track_set_key_value(0,0,100.0)
    b.track_set_key_value(0,1,110.0)
    var added := book.add_animation(&"walk",a)
    book.add_animation(&"wait",b)
    book.rename_animation(&"wait",&"idle")
    var copy := book.duplicate() as AnimationLibrary
    copy.remove_animation(&"idle")
    rows.append([copy.get_animation_list(),copy.get_animation(&"walk")==a,book.has_animation(&"idle")])
    p.rename_animation_library(&"run",&"motion")
    rows.append([added,book.get_animation_list(),book.get_animation_list_size(),p.get_animation_list(),
            p.find_animation(a),p.find_animation_library(b),p.get_animation(&"motion/walk")==a,
            a.method_track_get_name(methods,1),a.method_track_get_params(methods,1)])
    a.add_marker(&"enter",0.125)
    a.add_marker(&"leave",0.875)
    p.play_section_with_markers(&"motion/walk",&"enter",&"leave")
    p.advance(0.125)
    rows.append(state(p))
    a.track_set_key_value(track,1,20.0)
    p.advance(0.25)
    rows.append(state(p))
    a.track_set_path(track,^".:position:y")
    p.advance(0.125)
    rows.append(state(p))
    a.track_set_enabled(track,false)
    p.advance(0.0625)
    rows.append(state(p))
    a.track_set_enabled(track,true)
    p.set_section(0.125,0.625)
    rows.append(state(p))
    p.reset_section()
    p.seek(0.375,true,true)
    rows.append(state(p))
    p.pause()
    p.advance(0.125)
    rows.append(state(p))
    p.play_section_with_markers_backwards(&"motion/walk",&"enter",&"leave")
    p.advance(0.25)
    rows.append(state(p))
    p.stop(true)
    rows.append([p.is_animation_active(),p.has_section(),p.assigned_animation])
    a.track_set_path(track,^".:position:x")
    p.animation_set_next(&"motion/walk",&"motion/idle")
    p.set_blend_time(&"motion/walk",&"motion/idle",0.5)
    p.play(&"motion/walk")
    p.advance(0.125)
    rows.append(state(p))
    p.advance(1.0)
    rows.append(state(p))
    for dt in [0.125,0.125,0.125,0.125,0.125]:
        p.advance(dt)
        rows.append(state(p))
    p.play(&"motion/walk",0.375)
    p.advance(0.125)
    rows.append(state(p))
    p.advance(0.125)
    rows.append(state(p))
    p.stop()
    var single := Animation.new()
    var k := single.add_track(Animation.TYPE_VALUE)
    single.track_set_path(k,^".:position:x")
    single.track_insert_key(k,0.0,14.0)
    book.add_animation(&"single",single)
    p.play(&"motion/single")
    p.advance(0.125)
    rows.append(position)
    single.track_set_key_time(k,0,2.0)
    position.x = 20.0
    p.advance(0.125)
    rows.append(position)
    single.track_set_key_time(k,0,0.0)
    p.advance(0.125)
    rows.append(position)
    p.stop()
    book.add_animation(&"single",Animation.new())
    book.remove_animation(&"idle")
    p.remove_animation_library(&"motion")
    book.add_animation(&"after",b)
    rows.append([p.get_animation_list(),p.get_animation_library_list(),events])
    p.queue_free()
    return rows

func curves() -> Array:
    var a := Animation.new()
    var t := a.add_track(Animation.TYPE_VALUE)
    a.track_insert_key(t,0.125,5.5)
    a.track_insert_key(t,0.375,-0.75)
    a.track_insert_key(t,0.5,2.25,-2.0)
    a.track_insert_key(t,0.75,0.125)
    a.track_insert_key(t,0.875,-2.625)
    var rows := []
    for loop in [Animation.LOOP_NONE,Animation.LOOP_LINEAR,Animation.LOOP_PINGPONG]:
        a.set_loop_mode(loop)
        for mode in [Animation.INTERPOLATION_NEAREST,Animation.INTERPOLATION_LINEAR,Animation.INTERPOLATION_CUBIC,
                Animation.INTERPOLATION_LINEAR_ANGLE,Animation.INTERPOLATION_CUBIC_ANGLE,Animation.INTERPOLATION_MAKIMA,Animation.INTERPOLATION_MAKIMA_ANGLE]:
            a.track_set_interpolation_type(t,mode)
            rows.append([a.value_track_interpolate(t,0.0),a.value_track_interpolate(t,0.25),
                    a.value_track_interpolate(t,0.5625,true),a.value_track_interpolate(t,0.8125),a.value_track_interpolate(t,0.9375)])
    a.set_loop_mode(Animation.LOOP_NONE)
    a.track_set_interpolation_type(t,Animation.INTERPOLATION_LINEAR)
    a.value_track_set_update_mode(t,Animation.UPDATE_DISCRETE)
    rows.append([a.value_track_get_update_mode(t),a.value_track_interpolate(t,0.25),a.value_track_interpolate(t,0.25,true)])
    a.clear()
    t = a.add_track(Animation.TYPE_VALUE)
    a.track_insert_key(t,0.0,-3)
    a.track_insert_key(t,1.0,3)
    rows.append([a.value_track_interpolate(t,0.25),a.value_track_interpolate(t,0.75)])
    return rows

func capture_motion() -> Array:
    var p := AnimationPlayer.new()
    p.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    add_child(p)
    var a := Animation.new()
    var t := a.add_track(Animation.TYPE_VALUE)
    a.track_set_path(t,^".:position")
    a.value_track_set_update_mode(t,Animation.UPDATE_CAPTURE)
    a.track_insert_key(t,0.5,Vector2(24,48))
    a.track_insert_key(t,1.0,Vector2(32,64))
    var book := AnimationLibrary.new()
    book.add_animation(&"jump",a)
    p.add_animation_library(&"",book)
    var rows := [[p.playback_auto_capture,p.playback_auto_capture_duration,p.playback_auto_capture_transition_type,
            p.playback_auto_capture_ease_type,p.clear_cache_on_stop,p.callback_mode_discrete,p.deterministic,a.is_capture_included()]]
    position = Vector2(8,0)
    p.play(&"jump")
    p.advance(0.125)
    rows.append(position)
    p.advance(0.25)
    rows.append(position)
    p.advance(0.375)
    rows.append(position)
    p.stop(true)
    position = Vector2(0,-4)
    p.play_with_capture(&"jump",0.5,-1.0,1.0,false,Tween.TRANS_QUAD,Tween.EASE_IN)
    p.advance(0.125)
    rows.append(position)
    p.advance(0.125)
    rows.append(position)
    p.queue_free()
    return rows

func discrete_blend() -> Array:
    var p := AnimationPlayer.new()
    p.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    add_child(p)
    var a := Animation.new()
    var t := a.add_track(Animation.TYPE_VALUE)
    a.track_set_path(t,^".:position:x")
    a.track_insert_key(t,0.0,0.0)
    a.track_insert_key(t,1.0,10.0)
    var b := Animation.new()
    a.copy_track(t,b)
    b.track_set_path(t,^".:position:y")
    b.track_set_key_value(t,0,100.0)
    b.track_set_key_value(t,1,110.0)
    var reset := Animation.new()
    var r := reset.add_track(Animation.TYPE_VALUE)
    reset.track_set_path(r,^".:position:y")
    reset.track_insert_key(r,0.0,30.0)
    var book := AnimationLibrary.new()
    book.add_animation(&"a",a)
    book.add_animation(&"b",b)
    book.add_animation(&"RESET",reset)
    p.add_animation_library(&"",book)
    p.deterministic = true
    position = Vector2(0,22)
    p.play(&"a")
    p.advance(0.25)
    var rows := [position]
    p.play(&"b",0.5)
    for n in range(5):
        p.advance(0.125)
        rows.append(position)
    p.stop()
    p.deterministic = false
    b.track_set_path(t,^".:position:x")
    b.value_track_set_update_mode(t,Animation.UPDATE_DISCRETE)
    b.track_insert_key(t,0.25,120.0)
    b.track_insert_key(t,0.375,130.0)
    for mode in [AnimationMixer.ANIMATION_CALLBACK_MODE_DISCRETE_DOMINANT,AnimationMixer.ANIMATION_CALLBACK_MODE_DISCRETE_RECESSIVE,
            AnimationMixer.ANIMATION_CALLBACK_MODE_DISCRETE_FORCE_CONTINUOUS]:
        p.set_callback_mode_discrete(mode)
        p.play(&"a")
        p.advance(0.125)
        p.play(&"b",0.5)
        for n in range(5):
            p.advance(0.125)
            rows.append(position)
        p.stop()
    p.queue_free()
    return rows

func nested_state(p: AnimationPlayer, child: AnimationPlayer) -> Array:
    return [p.current_animation_position,child.is_animation_active(),child.is_playing(),
            child.current_animation,child.assigned_animation,
            child.current_animation_position if child.is_animation_active() else -1,position.y]

func nested() -> Array:
    var p := AnimationPlayer.new()
    var child := AnimationPlayer.new()
    p.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    child.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    child.name = "Nested"
    add_child(p)
    add_child(child)
    var a := Animation.new()
    var t := a.add_track(Animation.TYPE_ANIMATION)
    a.track_set_path(t,^"Nested")
    a.animation_track_insert_key(t,0.25,&"run")
    a.animation_track_insert_key(t,0.625,&"run")
    a.animation_track_set_key_animation(t,1,&"[stop]")
    a.animation_track_insert_key(t,0.875,&"run")
    var book := AnimationLibrary.new()
    book.add_animation(&"a",a)
    book.add_animation(&"b",Animation.new())
    p.add_animation_library(&"",book)
    var c := Animation.new()
    var i := c.add_track(Animation.TYPE_VALUE)
    c.track_set_path(i,^".:position:y")
    c.track_insert_key(i,0.0,0.0)
    c.track_insert_key(i,1.0,20.0)
    var sub := AnimationLibrary.new()
    sub.add_animation(&"run",c)
    child.add_animation_library(&"",sub)
    position = Vector2.ZERO
    p.play(&"a")
    p.advance(0.125)
    var rows := [nested_state(p,child)]
    p.advance(0.25)
    rows.append(nested_state(p,child))
    child.advance(0.1)
    rows.append(nested_state(p,child))
    p.seek(0.5,true)
    rows.append(nested_state(p,child))
    child.advance(0.0)
    rows.append(nested_state(p,child))
    p.seek(0.75,true)
    rows.append(nested_state(p,child))
    p.advance(0.125)
    rows.append(nested_state(p,child))
    p.clear_cache_on_stop = false
    p.pause()
    rows.append(nested_state(p,child))
    p.seek(0.5,true)
    rows.append(nested_state(p,child))
    p.seek(0.375,true,true)
    rows.append(nested_state(p,child))
    p.play(&"a")
    p.advance(0.25)
    rows.append(nested_state(p,child))
    p.advance(0.25)
    rows.append(nested_state(p,child))
    p.play(&"b")
    rows.append(nested_state(p,child))
    p.queue_free()
    child.queue_free()
    return rows

func run_checks() -> Array:
    return [authored(),edit(),runtime(),curves(),capture_motion(),nested(),discrete_blend()]

func invalid_calls() -> Array:
    var p := AnimationPlayer.new()
    var book := AnimationLibrary.new()
    var a := Animation.new()
    var results := [book.add_animation(&"",a),book.add_animation(&"bad/name",a),book.add_animation(&"ok",a)]
    results.append(p.add_animation_library(&"bad:name",book))
    results.append(p.add_animation_library(&"",book))
    results.append(p.add_animation_library(&"",AnimationLibrary.new()))
    results.append(p.add_animation_library(&"second",book))
    book.rename_animation(&"ok",&"[stop]")
    p.assigned_animation = &"missing"
    p.play(&"missing")
    p.play_section_with_markers(&"missing",&"",&"")
    p.play_section(&"ok",0.75,0.25)
    p.play_section_with_markers(&"ok",&"absent",&"")
    p.set_blend_time(&"ok",&"ok",-1.0)
    results.append([p.is_animation_active(),p.is_playing(),p.get_blend_time(&"ok",&"ok"),p.get_animation_list()])
    p.play(&"ok")
    p.play_backwards(&"missing")
    results.append([p.is_animation_active(),p.is_playing(),p.current_animation,p.get_playing_speed()])
    p.free()
    return results
'''

ORACLE = '''extends SceneTree
func _initialize():
    call_deferred("run")

func unpack(v):
    match typeof(v):
        TYPE_VECTOR2: return [v.x,v.y]
        TYPE_COLOR: return [v.r,v.g,v.b,v.a]
        TYPE_ARRAY: return v.map(unpack)
        TYPE_NODE_PATH,TYPE_STRING_NAME: return str(v)
    return v

func run():
    var node = load("res://main.tscn").instantiate()
    root.add_child(node)
    var data = unpack(node.run_checks())
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(data,"",true,true))
    quit()
'''

DRIVER = '''
const game=pkg.createGame()
const scene=game.tree.current_scene
function unpack(x){
  if(!x||typeof x!=='object')return x
  if(Array.isArray(x))return x.map(unpack)
  if('r' in x)return [x.r,x.g,x.b,x.a]
  if('x' in x)return [x.x,x.y]
  return x
}
console.log(JSON.stringify(unpack(scene.run_checks())))
'''

def rejects(project, raw, events):
    for failure, code in [('disabled','MODULE_DISABLED'),('corrupt','ANIMATION_MARKER'),
                          ('order','ANIMATION_MARKER'),('blend','ANIMATION_BLEND'),
                          ('next','ANIMATION_NAME'),('interpolation','ANIMATION_MODE')]:
        data=deepcopy(raw)
        clip=data['catalog']['res://main.tscn::intro']
        player=data['scenes']['res://main.tscn']['nodes'][1]
        if failure=='corrupt':clip['markers'][0][2]=[1.0,0.0]
        if failure=='order':clip['markers'].reverse()
        if failure=='interpolation':clip['tracks'][2]['interpolation']=7
        for key,v in player['props']:
            if key!='gdmini_playback':continue
            if failure=='blend' and 'blends' in v['v']:v['v']['blends'][0][2]=-1
            if failure=='next' and 'next' in v['v']:v['v']['next'][1]='missing'
        try:issues=link(project,data,events,('timeline_events',) if failure=='disabled' else ())[2]
        except Unsupported as exc:issues=[exc.issue]
        assert any(i['code']==code for i in issues),(failure,issues)

def invalid_calls(project,work,module):
    # Expected native error diagnostics belong only to this separate run.
    src=work/'negative'
    stage(project,src)
    invoke(STOCK,src,work/'editor',['--editor','--import'])
    (src/'probe.gd').write_text(ORACLE.replace('node.run_checks()', 'node.invalid_calls()'),'utf8')
    user=work/'profile'
    try:invoke(STOCK,src,user,['--script','res://probe.gd','--quit-after','600'])
    except Unsupported as exc:
        assert exc.issue['code']=='FRONTEND',exc
    else:raise AssertionError('expected Godot invalid animation diagnostics')
    log=(user/'run.log').read_text('utf8')
    assert 'SCRIPT ERROR' not in log and 'Invalid animation name' in log and 'library twice' in log,log[-1300:]
    expected=read(src/'.godot/probe.json')
    assert expected[:7]==[31,31,0,31,0,32,32],expected
    actual=replay(module,DRIVER.replace('scene.run_checks()', 'scene.invalid_calls()'))
    compare(actual,expected,'invalid')

def reject_scripts(work):
    # All are valid Godot scripts. The 2D exporter must reject them before
    # generating JS, including a project with no serialized Animation assets.
    project=work/'unsupported'
    project.mkdir()
    shutil.copy(TESTS/'web_services/project.godot',project)
    (project/'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Stage" type="Node2D"]
script = ExtResource("1")
''','utf8')
    (project/'main.gd').write_text('''extends Node2D

func unsupported_track():
    var a := Animation.new()
    a.add_track(Animation.TYPE_POSITION_3D)

func unsafe_path():
    var a := Animation.new()
    var t := a.add_track(Animation.TYPE_VALUE)
    a.track_set_path(t,^".:__proto__")

func deep_copy():
    var a := Animation.new()
    return a.duplicate(true)
''','utf8')
    raw,events,issues=extract(project)
    assert not issues,issues
    for disabled,expected in [((),{'ANIMATION_MODE','SYMBOL','RESOURCE_DUPLICATE'}),
                              (('timeline_events',),{'MODULE_DISABLED'})]:
        try:issues=link(project,deepcopy(raw),events,disabled)[2]
        except Unsupported as exc:issues=[exc.issue]
        assert expected<={issue['code'] for issue in issues},issues

def simple_export(work):
    # A P5 pose-only project must not carry editor or tween implementations.
    project=TESTS/'fixtures/timeline'
    raw,events,issues=extract(project)
    assert not issues,issues
    ir,files,issues=link(project,raw,events,('timeline_events',))
    assert not issues,issues
    dest=work/'pose'
    dest.mkdir()
    build_payload(dest,'module',ir,files,renderer='webgl2')
    assert not {'dist/animation-tree.js','dist/easing.js','dist/tween.js'}&read(dest/'report/modules.json').keys()
    code=(dest/'payload/game.mjs').read_text('utf8')
    for name in ('track_insert_key','add_animation_library','add_marker','play_section_with_markers'):
        assert name not in code,name
    assert replay(dest/'payload/game.mjs','''const game=pkg.createGame()
const panel=game.tree.current_scene
panel.get_node("Clock").advance(0.125)
console.log(JSON.stringify(panel.get_node("Card").position.x))''')==32

def test(work):
    project=work/'project'
    project.mkdir()
    shutil.copy(TESTS/'web_services/project.godot',project)
    (project/'bank.tres').write_text(BANK,'utf8')
    (project/'main.tscn').write_text(SCENE,'utf8')
    (project/'main.gd').write_text(SCRIPT,'utf8')
    raw,events,issues=extract(project)
    assert not issues,issues
    ir,files,issues=link(project,raw,events)
    assert not issues,issues
    assert {'timeline','timeline_events','resource_changed'}<={f['id'] for f in ir['features']}
    dest=work/'game'
    dest.mkdir()
    build_payload(dest,'module',ir,files,renderer='webgl2')
    mods=read(dest/'report/modules.json')
    assert all(mods.get('dist/'+name+'.js',0)>0 for name in ('animation-player','animation','animation-track','easing')),mods
    assert not {'dist/animation-tree.js','dist/tween.js','dist/audio.js','dist/physics-space.js'}&mods.keys()
    actual=replay(dest/'payload/game.mjs',DRIVER)
    expected=oracle(project,ORACLE)
    for name,got,want in zip(('authored','edit','runtime','curves','capture','nested','discrete'),actual,expected,strict=True):
        compare(got,want,name,tolerance=.000025)
    rejects(project,raw,events)
    invalid_calls(project,work,dest/'payload/game.mjs')
    reject_scripts(work)
    simple_export(work)
    print('PASS 4.8 2D animation authoring and playback',sum(map(len,actual)),'snapshots, invalid calls, 10 export checks, pruning')

if __name__=='__main__':
    toolcheck()
    root=Path(os.environ.get('GDMINI_ANIMATION_EDIT_WORK',HOME/'.work/animation-edit')).resolve()
    root.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='test-',dir=root) as temp:
        test(Path(temp))
