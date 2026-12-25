extends Node
@export var lamps: Array[TestLamp] = []
@export var members: Array[Node] = []
@export var paths: Array[NodePath] = []
@export var captions: Array[String] = []
var light_count := 0
func _ready() -> void:
    for item in lamps:
        if item != null:
            item.lit.connect(note)
func note() -> void:
    light_count += 1
func clone_rack(flags: int) -> Node:
    if flags == 7:
        return duplicate(7)
    return duplicate()
