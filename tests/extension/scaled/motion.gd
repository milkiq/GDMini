extends Node

@onready var cursor: Node2D = $Pivot/Leaf

func _physics_process(_delta: float):
    cursor.global_translate(Vector2(4.0, -12.0))
