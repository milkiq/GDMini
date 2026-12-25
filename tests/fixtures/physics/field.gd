extends Node2D

var enters := 0
var leaves := 0

func _entered(_body: Node2D):
    enters += 1

func _exited(_body: Node2D):
    leaves += 1
