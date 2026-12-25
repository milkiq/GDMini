class_name GateCard
extends Resource

@export var amount: int = 1
@export var next: PackedScene
@export var routes: Dictionary = {}

func award() -> int:
    return amount + 3
