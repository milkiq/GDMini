extends Node

var phase = 0

func _init():
    phase = 1

func _enter_tree():
    phase += 2

func _ready():
    phase += 4

func bump():
    phase += 8

func unreferenced(path: String):
    return load(path)
