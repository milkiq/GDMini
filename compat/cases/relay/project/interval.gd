extends Node2D
var time: int = 0

func _physics_process(_delta: float):
    time += 1
    if time == 3:
        var stage: PackedScene = ResourceLoader.load("res://world.tscn")
        Session.result = get_tree().change_scene_to_packed(stage)
