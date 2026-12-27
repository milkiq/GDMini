extends Node2D

@onready var body: RigidBody2D = $Body
@onready var pilot: RigidBody2D = $Pilot
@onready var faller: RigidBody2D = $Faller
@onready var ground: StaticBody2D = $Ground
@onready var belt: StaticBody2D = $Belt
@onready var rider: CharacterBody2D = $Rider
@onready var platform: AnimatableBody2D = $Platform
var reports: Array = []
var tick := 0
var events := 0
var changes := 0

func _ready():
    faller.body_entered.connect(enter)
    faller.body_exited.connect(exit_body)
    faller.sleeping_state_changed.connect(changed)

func enter(node: Node):
    if node == ground:
        events += 1

func exit_body(node: Node):
    if node == ground:
        events += 10

func changed():
    changes += 1

func query():
    var rid := rider.get_rid()
    var p := PhysicsTestMotionParameters2D.new()
    p.from = rider.global_transform
    p.motion = Vector2(0, 10)
    var result := PhysicsTestMotionResult2D.new()
    var hit := PhysicsServer2D.body_test_motion(rid, p, result)
    reports.append([hit, result.get_collider() == belt, result.get_collision_normal().y,
        result.get_collider_velocity().x, result.get_collider_rid() == belt.get_rid(),
        result.get_collision_local_shape(), result.get_collider_shape(), result.get_travel().y])
    p.exclude_bodies = [belt.get_rid()]
    reports.append([PhysicsServer2D.body_test_motion(rid, p, result), result.get_travel().y])
    p.exclude_bodies = []
    p.exclude_objects = [belt.get_instance_id()]
    reports.append([PhysicsServer2D.body_test_motion(rid, p), PhysicsServer2D.body_get_mode(rid),
        PhysicsServer2D.body_get_shape_count(rid), PhysicsServer2D.body_get_shape(rid, 0).is_valid(),
        PhysicsServer2D.body_get_space(rid) == get_world_2d().space,
        PhysicsServer2D.space_get_direct_state(get_world_2d().space) == get_world_2d().direct_space_state])
    var m := body.physics_material_override
    var fresh := PhysicsMaterial.new()
    fresh.friction = 0.25
    reports.append([m.friction, m.bounce, m.rough, m.absorbent, fresh.get_friction(),
        PhysicsServer2D.body_get_param(body.get_rid(), PhysicsServer2D.BODY_PARAM_MASS),
        PhysicsServer2D.body_get_mode(platform.get_rid()), platform.sync_to_physics])

func _physics_process(_delta: float):
    tick += 1
    if tick == 1:
        query()
    var id := body.get_rid()
    var state := PhysicsServer2D.body_get_direct_state(id)
    reports.append([tick, body.position.x, body.position.y, body.rotation, body.linear_velocity.x,
        body.linear_velocity.y, body.angular_velocity, body.sleeping, body.freeze, body.get_gravity().y,
        state.inverse_mass, state.inverse_inertia, state.total_linear_damp, state.total_angular_damp,
        state.linear_velocity.y, state.angular_velocity, state.sleeping,
        pilot.position.x, pilot.position.y, pilot.linear_velocity.x, pilot.linear_velocity.y])
    reports.append([faller.position.y, faller.linear_velocity.y, faller.get_contact_count(),
        faller.get_colliding_bodies().size(), faller.sleeping, events, changes, faller.get_gravity().y])
    var floor_state := PhysicsServer2D.body_get_direct_state(faller.get_rid())
    if floor_state.get_contact_count() > 0:
        reports.append([floor_state.get_contact_collider(0) == ground.get_rid(),
            floor_state.get_contact_collider_object(0) == ground, floor_state.get_contact_local_normal(0).y,
            floor_state.get_contact_local_shape(0), floor_state.get_contact_collider_shape(0),
            floor_state.center_of_mass_local.x, floor_state.center_of_mass_local.y])
    rider.velocity = Vector2(0, 180)
    rider.move_and_slide()
    reports.append([rider.position.x, rider.position.y, rider.is_on_floor(),
        rider.get_platform_velocity().x, rider.get_real_velocity().x, platform.position.x])
    if tick == 1:
        body.apply_central_impulse(Vector2(60, 0))
        body.apply_torque_impulse(50)
        platform.position = Vector2(60, 240)
        reports.append([body.linear_velocity.x, state.linear_velocity.x, platform.position.x])
    if tick == 2:
        PhysicsServer2D.body_apply_central_force(id, Vector2(120, 0))
        body.apply_torque(-30)
        platform.position = Vector2(70, 240)
    if tick == 3:
        body.freeze = true
        body.add_constant_central_force(Vector2(60, 0))
        body.add_constant_torque(1.0)
    if tick == 5:
        body.freeze = false
    if tick == 6:
        faller.sleeping = true
    if tick == 7:
        body.sleeping = true
    if tick == 8:
        faller.apply_central_impulse(Vector2(0, -120))
    if tick == 9:
        PhysicsServer2D.body_apply_central_impulse(id, Vector2(0, -60))
    if tick == 10:
        body.apply_impulse(Vector2(1, 0), Vector2(0, 3))
        body.constant_force = Vector2.ZERO
        body.constant_torque = 0
