extends Node2D
@export var pace: int = 1
var weight: int = 0

func _init():
    weight = 2

func _ready():
    weight += pace

func _exit_tree():
    Session.leaves += 1
