extends Node2D

@onready var body: StaticBody2D = $Body
@onready var peer: Area2D = $Peer
@onready var zone: Area2D = $Zone
@onready var left: CollisionShape2D = $Zone/Left
@onready var right: CollisionShape2D = $Zone/Right
var reports: Array = []
var tick := 0

func _ready():
    zone.body_entered.connect(body_in)
    zone.body_exited.connect(body_out)
    zone.area_entered.connect(area_in)
    zone.area_exited.connect(area_out)
    zone.body_shape_entered.connect(body_shape_in)
    zone.body_shape_exited.connect(body_shape_out)
    zone.area_shape_entered.connect(area_shape_in)
    zone.area_shape_exited.connect(area_shape_out)

func body_in(node: Node2D):
    reports.append([tick, 1, node == body])

func body_out(node: Node2D):
    reports.append([tick, -1, node == body])

func area_in(node: Area2D):
    reports.append([tick, 2, node == peer])

func area_out(node: Area2D):
    reports.append([tick, -2, node == peer])

func body_shape_in(rid: RID, node: Node2D, other: int, own: int):
    reports.append([tick, 3, rid == body.get_rid(), node == body, other, own])

func body_shape_out(rid: RID, node: Node2D, other: int, own: int):
    reports.append([tick, -3, rid == body.get_rid(), node == body, other, own])

func area_shape_in(rid: RID, node: Area2D, other: int, own: int):
    reports.append([tick, 4, rid == peer.get_rid(), node == peer, other, own])

func area_shape_out(rid: RID, node: Area2D, other: int, own: int):
    reports.append([tick, -4, rid == peer.get_rid(), node == peer, other, own])

func _physics_process(_delta: float):
    tick += 1
    if tick == 2:
        left.disabled = true
    if tick == 3:
        right.disabled = true
    if tick == 4:
        left.disabled = false
        right.disabled = false
    if tick == 5:
        zone.monitoring = false
    if tick == 6:
        zone.monitoring = true
    if tick == 7:
        remove_child(body)
        remove_child(peer)
    if tick == 8:
        body.queue_free()
        peer.queue_free()
        reports.append([tick, zone.has_overlapping_areas(), zone.has_overlapping_bodies()])
