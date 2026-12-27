extends Node2D

@onready var orb: RigidBody2D = $Orb
@onready var cloud: Area2D = $Cloud
@onready var pool: Area2D = $Pool
var tick := 0
var reports: Array = []

func _ready():
    var empty := Area2D.new()
    reports.append([empty.get_linear_damp(), empty.get_angular_damp(),
        empty.get_linear_damp_space_override_mode(), empty.get_angular_damp_space_override_mode()])
    empty.free()
    reports.append([pool.get_linear_damp(), pool.get_angular_damp(), cloud.linear_damp, cloud.angular_damp])

func _physics_process(_delta: float):
    tick += 1
    var body := PhysicsServer2D.body_get_direct_state(orb.get_rid())
    reports.append([tick, body.total_linear_damp, body.total_angular_damp,
        body.total_gravity.x, body.total_gravity.y, orb.linear_velocity.x,
        orb.linear_velocity.y, orb.angular_velocity, orb.position.x, orb.position.y])
    if tick == 2:
        cloud.set_linear_damp_space_override_mode(Area2D.SPACE_OVERRIDE_COMBINE_REPLACE)
        cloud.set_angular_damp_space_override_mode(Area2D.SPACE_OVERRIDE_REPLACE)
        cloud.gravity_space_override = Area2D.SPACE_OVERRIDE_COMBINE
    if tick == 4:
        pool.set_linear_damp(-0.25)
        pool.set_angular_damp(-1.0)
        cloud.angular_damp_space_override = Area2D.SPACE_OVERRIDE_DISABLED
        cloud.linear_damp_space_override = Area2D.SPACE_OVERRIDE_DISABLED
        cloud.gravity_space_override = Area2D.SPACE_OVERRIDE_DISABLED
    if tick == 6:
        orb.linear_damp_mode = RigidBody2D.DAMP_MODE_REPLACE
        orb.angular_damp_mode = RigidBody2D.DAMP_MODE_REPLACE
    if tick == 8:
        pool.collision_mask = 1
        orb.linear_damp_mode = RigidBody2D.DAMP_MODE_COMBINE
        orb.angular_damp_mode = RigidBody2D.DAMP_MODE_COMBINE
    if tick == 10:
        cloud.set_linear_damp_space_override_mode(Area2D.SPACE_OVERRIDE_COMBINE_REPLACE)
        cloud.set_angular_damp_space_override_mode(Area2D.SPACE_OVERRIDE_REPLACE)
        cloud.set_gravity_space_override_mode(Area2D.SPACE_OVERRIDE_REPLACE_COMBINE)
    if tick == 12:
        pool.collision_mask = 2
    if tick == 14:
        pool.priority = 5.0
