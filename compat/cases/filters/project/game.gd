extends Node2D
@onready var gate: Area2D = $Gate
@onready var visitor: Area2D = $Visitor
@onready var first: CollisionShape2D = $Visitor/A
@onready var second: CollisionShape2D = $Visitor/B
@onready var badge: ColorRect = $Badge
var tick := 0
var hits := 0
var left := 0
var reverse := 0
var overlap := false
var count := 0
var flags := false
var last_name := ""

func _ready():
    gate.area_entered.connect(entered)
    gate.area_exited.connect(exited)
    visitor.area_entered.connect(back)

func entered(other: Area2D):
    hits += 1
    last_name = String(other.name)
    badge.show()

func exited(_other: Area2D):
    left += 1
    badge.hide()

func back(_other: Area2D):
    reverse += 1

func _physics_process(_dt: float):
    tick += 1
    if tick == 2:
        gate.set_collision_mask_value(4, true)
    if tick == 4:
        first.disabled = true
    if tick == 6:
        second.disabled = true
    if tick == 8:
        first.disabled = false
    if tick == 10:
        visitor.set_collision_layer_value(4, false)
    if tick == 12:
        visitor.set_collision_layer_value(4, true)
        if gate.get_collision_mask_value(4):
            flags = visitor.get_collision_layer_value(4)
    if tick == 14:
        gate.monitoring = false
    if tick == 16:
        gate.monitoring = true
    if tick == 18:
        visitor.queue_free()
    overlap = false
    count = 0
    if gate.monitoring:
        overlap = gate.has_overlapping_areas()
        count = gate.get_overlapping_areas().size()
