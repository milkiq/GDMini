extends Node2D
const PART = preload("res://unit/unit.tscn")
var phase: int = 0
var left: Node2D
var right: Node2D

func _ready():
    Session.visits += 1
    Session.shared = PART == load("res://unit/unit.tscn")
    left = PART.instantiate()
    right = PART.instantiate()
    left.name = "West"
    right.name = "East"
    left.position = Vector2(48, 56)
    right.position = Vector2(130, 96)
    add_child(left)
    add_child(right)

func _physics_process(_delta: float):
    phase += 1
    if phase == 2:
        left.position.x += 8
        right.queue_free()
    if phase == 4:
        if Session.visits == 1:
            Session.prior = self
            var tree: SceneTree = get_tree()
            Session.result = tree.change_scene_to_file("res://interval.tscn")
