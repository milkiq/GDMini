extends Node

@export var stages: Array[PackedScene] = []
@export var cards: Array[GateCard] = []
@export var selected: GateCard
@export var spare: GateCard
var amount: int = 0
var spawned: Node

func _ready():
    amount = selected.award()
    spawned = stages[0].instantiate()
    add_child(spawned)
