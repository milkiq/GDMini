extends Node2D

@export var envelope: Curve
@export var ink: Gradient
var root_ok := false
var samples := 0.0

func _ready():
    root_ok = get_tree().get_root() == get_viewport()
    samples = envelope.sample_baked(0.42) + envelope.sample(0.67)

func _input(event: InputEvent):
    if event is InputEventScreenTouch and event.pressed:
        $Source/Mark.position.x += 5
        $Copy.flip_h = not $Copy.flip_h
