class_name ScoreLabel
extends RefCounted

var score: int = 0

func kind() -> StringName:
    return get_script().get_global_name()
