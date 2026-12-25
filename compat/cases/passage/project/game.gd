extends Node2D
signal started(leg: int)
signal departed
signal passed(visitor: Area2D)
signal arrived
@onready var token: Area2D = $Token
@onready var gate: Area2D = $Gate
@onready var lamp: ColorRect = $Lamp
var leg := 0
var running := false
var entered_count := 0
var exited_count := 0
var seen := false

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            if not running:
                if leg == 3:
                    token.position = Vector2(32,72)
                    leg = 0
                leg += 1
                running = true
                started.emit(leg)

func _physics_process(_delta: float):
    if running:
        if token.position.x == 32:
            departed.emit()
        token.translate(Vector2(4,0))
        if token.position.x >= 224:
            running = false
            arrived.emit()

func reached(other: Area2D):
    seen = gate.overlaps_area(other)
    entered_count += 1
    running = false
    lamp.show()

func cleared(other: Area2D):
    seen = gate.has_overlapping_areas()
    exited_count += 1
    running = false
    lamp.hide()
    passed.emit(other)
