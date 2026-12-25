extends Node

signal poke
var count = 0
@onready var a: Sprite2D = $A
@onready var b: Sprite2D = $B

func _ready():
    poke.emit()
    assert(count == 1, "the preceding signal must remain live")
    var notify := func(): Store.bump()
    notify.call()

func sink():
    count += 1

func editor_guard():
    if Engine.is_editor_hint() or not OS.has_feature("editor"):
        return 31
    if OS.has_feature("editor"):
        return 31
    return load("res://missing-in-dead-code.tscn")

func snapshot(pick_b: bool):
    var first = a
    if pick_b:
        first = b
    first.hide()
    return [Store.phase,count,editor_guard(),a.visible,b.visible]

func open_reflection(name: String):
    return has_method(name)
