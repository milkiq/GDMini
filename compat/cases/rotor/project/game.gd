extends Node2D
@onready var bar: CollisionShape2D = $Carrier/Scanner/Bar
@onready var spare: CollisionShape2D = $Carrier/Scanner/Spare
@onready var rectangle: RectangleShape2D = bar.shape
@onready var other: RectangleShape2D = spare.shape
@onready var gauge: ColorRect = $Gauge
@onready var hit: ColorRect = $Hit
@onready var target: Area2D = $Target
@onready var loaded: RectangleShape2D = load("res://bar.tres")
@onready var preloaded: RectangleShape2D = preload("res://bar.tres")
var shared := false
var tick := 0
var width := 0.0
var active := false
func _physics_process(_dt: float):
    tick += 1
    if tick == 2:
        target.position.y = 87
    if tick == 4:
        rectangle.size = Vector2(8,4)
    if tick == 6:
        rectangle.size = Vector2(80,4)
    if tick == 8:
        bar.position.x = 32
    if loaded == preloaded:
        shared = other == loaded
    width = loaded.size.x
    gauge.size = Vector2(width,4)
func entered(_node: Area2D):
    active = true
    hit.show()
func exited(_node: Area2D):
    active = false
    hit.hide()
