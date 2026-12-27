extends Node2D

@onready var bucket: Node2D = $Bucket
@onready var actor: CharacterBody2D = $Bucket/Actor
@onready var wall: StaticBody2D = $Bucket/Wall
@onready var sensor: Area2D = $Bucket/Area
@onready var moving: RigidBody2D = $Bucket/Mover
var tick := 0
var reports: Array = []

func record_state():
    var rid := actor.get_rid()
    var state := get_world_2d().direct_space_state
    var query := PhysicsPointQueryParameters2D.new()
    query.collide_with_areas = true
    reports.append([tick, actor.disable_mode, PhysicsServer2D.body_get_mode(rid),
        PhysicsServer2D.body_get_space(rid).is_valid(), state.intersect_point(query).size(),
        PhysicsServer2D.body_get_mode(moving.get_rid()), moving.position.x, moving.linear_velocity.x,
        sensor.has_overlapping_bodies()])

func select_mode(value: int):
    actor.set_disable_mode(value)
    sensor.disable_mode = value
    moving.disable_mode = value
    wall.disable_mode = value
    record_state()

func _physics_process(_delta: float):
    tick += 1
    record_state()
    if tick == 2:
        bucket.process_mode = Node.PROCESS_MODE_DISABLED
        record_state()
    if tick == 3:
        select_mode(CollisionObject2D.DISABLE_MODE_MAKE_STATIC)
    if tick == 5:
        select_mode(CollisionObject2D.DISABLE_MODE_KEEP_ACTIVE)
    if tick == 7:
        bucket.process_mode = Node.PROCESS_MODE_INHERIT
        record_state()
