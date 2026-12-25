extends Node2D
@export var stamp: ShaderMaterial
var previous_edge := 0.0
var changed := false
func _input(event: InputEvent):
    if event is InputEventScreenTouch and event.pressed:
        toggle()

func toggle():
    previous_edge = stamp.get_shader_parameter("edge")
    changed = not changed
    if changed:
        stamp.set_shader_parameter("edge", 0.75)
        stamp.set_shader_parameter("enamel", Color(0.4,1.0,0.0,1.0))
    else:
        stamp.set_shader_parameter("edge", 0.25)
        stamp.set_shader_parameter("enamel", Color(1.0,0.5,0.25,1.0))
