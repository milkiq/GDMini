extends Node

func spawn():
    var instance = preload("res://shared/组件/repeated_scene_with_local_state.tscn").instantiate()
    instance.name = "Dynamic"
    add_child(instance)
    return instance
