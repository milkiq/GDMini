extends Node2D

@onready var actor: CharacterBody2D = $Actor
@onready var platform: StaticBody2D = $Platform
@onready var face: CollisionShape2D = $Platform/Shape
@onready var fence: StaticBody2D = $Fence
@onready var outline: CollisionPolygon2D = $Fence/Outline
@onready var wall: StaticBody2D = $Wall
@onready var lines: CollisionShape2D = $Wall/Lines
@onready var manual: StaticBody2D = $Manual
@onready var side: StaticBody2D = $Side
var tick := 0
var reports: Array = []

func attempt(at: Vector2, movement: Vector2):
    var hit := KinematicCollision2D.new()
    var collides := actor.test_move(Transform2D(0, at), movement, hit, 0.08, true)
    if collides:
        reports.append([true, hit.get_normal().x, hit.get_normal().y, hit.get_collider_shape_index(),
            hit.get_collider_shape() == face, hit.get_collider_shape() == manual, hit.get_collider_shape() == outline])
    else:
        reports.append([false])

func trace_line(x: float):
    var state := get_world_2d().direct_space_state
    var ray := PhysicsRayQueryParameters2D.create(Vector2(x, -40), Vector2(x, 40), 1)
    var result := state.intersect_ray(ray)
    if result.is_empty():
        reports.append([false])
    else:
        reports.append([true, result.position.y, result.shape, result.collider == fence, result.collider == wall,
            result.collider == manual, result.normal.y])

func segments():
    var owner := fence.get_shape_owners()[0]
    var chain: ConcavePolygonShape2D = fence.shape_owner_get_shape(owner, 0)
    var rails: ConcavePolygonShape2D = lines.shape
    reports.append([outline.build_mode, owner, fence.shape_owner_get_shape_count(owner), chain.segments.size(),
        chain.segments[0].x, chain.segments[7].y, rails.get_rect().size.x, rails.get_rect().size.y])
    var query := PhysicsPointQueryParameters2D.new()
    query.position = fence.position
    reports.append([get_world_2d().direct_space_state.intersect_point(query).size()])
    for x in [75, 90, 100, 119, 190, 200, 210]:
        trace_line(x)
    attempt(Vector2(100, -30), Vector2(0, 60))
    attempt(Vector2(100, 0), Vector2(40, 0))
    attempt(Vector2(200, -30), Vector2(0, 60))
    rails.set_segments(PackedVector2Array([Vector2(-3, -4), Vector2(3, -4)]))
    trace_line(190)
    trace_line(200)
    outline.build_mode = CollisionPolygon2D.BUILD_SOLIDS
    reports.append([outline.get_build_mode(), get_world_2d().direct_space_state.intersect_point(query).size()])

func rebuild_fence():
    var query := PhysicsPointQueryParameters2D.new()
    query.position = fence.position
    reports.append([outline.get_build_mode(), get_world_2d().direct_space_state.intersect_point(query).size()])
    outline.set_build_mode(CollisionPolygon2D.BUILD_SEGMENTS)
    outline.one_way_collision = true
    outline.one_way_collision_margin = 0.5
    reports.append([outline.is_one_way_collision_enabled(), outline.get_one_way_collision_margin(),
        outline.get_one_way_collision_direction().y])
    attempt(Vector2(100, 30), Vector2(0, -60))

func manual_shapes():
    var first := manual.create_shape_owner(manual)
    var second := manual.create_shape_owner(null)
    var box := RectangleShape2D.new()
    box.size = Vector2(8, 6)
    var disk := CircleShape2D.new()
    disk.radius = 2.0
    reports.append([first, second, manual.get_shape_owners().size(), manual.shape_owner_get_owner(first) == manual,
        manual.shape_owner_get_owner(second) == null, manual.get_shape_owner_one_way_collision_margin(first),
        manual.get_shape_owner_one_way_collision_direction(first).y, manual.is_shape_owner_disabled(first)])
    manual.shape_owner_set_transform(first, Transform2D(0, Vector2(10, 0)))
    manual.shape_owner_set_transform(second, Transform2D(0, Vector2(-10, 0)))
    manual.shape_owner_add_shape(first, box)
    manual.shape_owner_add_shape(second, disk)
    manual.shape_owner_add_shape(first, disk)
    reports.append([manual.shape_owner_get_shape_count(first), manual.shape_owner_get_shape_index(first, 1),
        manual.shape_owner_get_shape_index(second, 0), manual.shape_find_owner(2),
        manual.shape_owner_get_transform(first).origin.x, manual.shape_owner_get_shape(first, 0) == box])
    trace_line(290)
    trace_line(310)
    manual.shape_owner_remove_shape(first, 0)
    reports.append([manual.shape_owner_get_shape_index(first, 0), manual.shape_owner_get_shape_index(second, 0),
        manual.shape_find_owner(1), manual.shape_owner_get_shape(first, 0) == disk])
    trace_line(310)
    manual.shape_owner_set_disabled(second, true)
    reports.append([manual.is_shape_owner_disabled(second)])
    trace_line(290)
    manual.shape_owner_set_one_way_collision(first, true)
    manual.shape_owner_set_one_way_collision_margin(first, 1.5)
    manual.shape_owner_set_one_way_collision_direction(first, Vector2(0, -2))
    reports.append([manual.is_shape_owner_one_way_collision_enabled(first),
        manual.get_shape_owner_one_way_collision_margin(first), manual.get_shape_owner_one_way_collision_direction(first).y])
    attempt(Vector2(310, -20), Vector2(0, 40))
    attempt(Vector2(310, 20), Vector2(0, -40))
    manual.shape_owner_clear_shapes(first)
    manual.remove_shape_owner(second)
    reports.append([manual.shape_owner_get_shape_count(first), manual.get_shape_owners().size()])
    trace_line(310)
    manual.shape_owner_add_shape(first, box)

func owner_motion():
    trace_line(310)
    attempt(Vector2(310, -10), Vector2(0, 10))
    attempt(Vector2(310, 10), Vector2(0, -10))
    var key := manual.get_shape_owners()[0]
    manual.shape_owner_set_one_way_collision(key, true)
    attempt(Vector2(310, -10), Vector2(0, 10))
    attempt(Vector2(310, 10), Vector2(0, -10))
    manual.shape_owner_set_disabled(key, true)
    trace_line(310)
    manual.shape_owner_set_disabled(key, false)

func platform_options():
    reports.append([face.one_way_collision, face.one_way_collision_margin, face.one_way_collision_direction.y])
    for y in [-12.0, -5.5, -4.0, 4.0, 5.5, 12.0]:
        for dy in [-24.0, 0.0, 24.0]:
            attempt(Vector2(0, y), Vector2(0, dy))
    face.set_one_way_collision_direction(Vector2(3, 0))
    reports.append([face.get_one_way_collision_direction().x])
    attempt(Vector2(-32, 0), Vector2(64, 0))
    attempt(Vector2(32, 0), Vector2(-64, 0))
    face.one_way_collision_direction = Vector2.DOWN
    trace_line(0)

func owner_changes():
    var key := platform.get_shape_owners()[0]
    platform.shape_owner_set_transform(key, Transform2D(0, Vector2(0, 2)))
    platform.shape_owner_set_one_way_collision_direction(key, Vector2(1, 1))
    platform.shape_owner_set_disabled(key, true)
    reports.append([platform.get_shape_owner_one_way_collision_direction(key).x, face.one_way_collision_direction.x,
        platform.is_shape_owner_disabled(key), face.disabled, platform.shape_owner_get_transform(key).origin.y,
        face.position.y])
    trace_line(0)
    platform.shape_owner_set_disabled(key, false)
    trace_line(0)

func priorities():
    reports.append([side.collision_priority, side.get_collision_priority()])
    for weight in [0.1, 0.5, 1.0, 2.0, 4.0, 20.0]:
        side.set_collision_priority(weight)
        var contact := KinematicCollision2D.new()
        var hit := actor.test_move(Transform2D(0, Vector2(400, 0)), Vector2.ZERO, contact, 0.08, true)
        var step := contact.get_travel()
        reports.append([side.collision_priority, hit, step.x < -0.1, step.y < -0.1,
            step.x < step.y - 0.005, step.y < step.x - 0.005])

func _physics_process(_delta: float):
    tick += 1
    if tick == 1:
        platform_options()
        segments()
        manual_shapes()
        actor.velocity = Vector2(0, -1440)
    if tick == 2:
        rebuild_fence()
        owner_motion()
        actor.velocity = Vector2(0, 1440)
    if tick <= 2:
        var landed := actor.move_and_slide()
        reports.append([landed, actor.is_on_floor(), actor.is_on_ceiling(), actor.position.y < -5])
    if tick == 3:
        trace_line(310)
        attempt(Vector2(100, 30), Vector2(0, -60))
        attempt(Vector2(100, -30), Vector2(0, 40))
        owner_changes()
    if tick == 4:
        priorities()
        trace_line(0)
