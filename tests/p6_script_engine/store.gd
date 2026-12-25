class_name ProbeStore
extends Node

var registered: bool
var before: float
var seen := 0

func _enter_tree():
    before = Engine.physics_jitter_fix
    if not Engine.has_singleton("StatusProbe"):
        Engine.register_singleton("StatusProbe", self)
        registered = true
    Engine.physics_jitter_fix = 0.25

func _exit_tree():
    if Engine.has_singleton("StatusProbe"):
        Engine.unregister_singleton("StatusProbe")

func bump():
    seen += 1
