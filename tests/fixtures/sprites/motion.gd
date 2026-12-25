extends Node2D

const LIBRARY = preload("res://book.tres")
var changes := 0
var finishes := 0
var length := 0
@onready var major: AnimatedSprite2D = $Major
@onready var minor: AnimatedSprite2D = $Minor
@onready var strip: Sprite2D = $Strip

func _ready():
    length = LIBRARY.get_frame_count(&"walk")
    minor.play_backwards(&"once")

func _changed():
    changes += 1
    if major.frame == 2:
        strip.frame = 3
    else:
        strip.frame = 4

func _finished():
    finishes += 1
