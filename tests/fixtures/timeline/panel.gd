extends Node2D

@onready var animator: AnimationPlayer = $Clock
var transitions := 0
var finishes := 0
var starts := 0

func _ready():
    animator.play(&"move")
    animator.queue(&"pulse")

func _started(_name: StringName):
    starts += 1

func _finished(_name: StringName):
    finishes += 1

func _changed(_from: StringName, _to: StringName):
    transitions += 1

func reverse():
    animator.clear_queue()
    animator.play_backwards(&"move")

func jump(where: float):
    animator.seek(where, true)
