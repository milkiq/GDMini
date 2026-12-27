extends Node2D

@onready var actor: CharacterBody2D = $Actor
@onready var ball: CircleShape2D = $Actor/Ball.shape
@onready var block: RectangleShape2D = $Zone/Trigger.shape
@onready var floor_body: StaticBody2D = $Floor
@onready var ground: WorldBoundaryShape2D = $Floor/Surface.shape
@onready var side: WorldBoundaryShape2D = $Wall/Side.shape
@onready var zone: Area2D = $Zone
@onready var half: Area2D = $Half
var tick := 0
var reports: Array = []

func ray(start: Vector2, end: Vector2, mask: int, inside: bool = false):
    var query := PhysicsRayQueryParameters2D.create(start, end, mask)
    query.hit_from_inside = inside
    query.collide_with_areas = true
    var result := get_world_2d().direct_space_state.intersect_ray(query)
    if result.is_empty():
        reports.append([false])
    else:
        reports.append([true, result.position.x, result.position.y, result.normal.x, result.normal.y,
            result.collider == floor_body, result.collider == half, result.shape])

func check_shape():
    var dynamic := WorldBoundaryShape2D.new()
    reports.append([dynamic.get_normal().x, dynamic.get_normal().y, dynamic.get_distance(),
        ground.get_distance(), side.normal.x, side.distance])
    dynamic.set_distance(3.0)
    dynamic.set_normal(Vector2.UP)
    var box := dynamic.get_rect()
    reports.append([box.position.x, box.position.y, box.size.x, box.size.y])
    var pose := Transform2D(0, Vector2(0, -4))
    var touch := Transform2D(0, Vector2(0, -5))
    reports.append([ball.collide(pose, dynamic, Transform2D.IDENTITY),
        ball.collide(touch, dynamic, Transform2D.IDENTITY),
        dynamic.collide(Transform2D.IDENTITY, block, pose)])
    var hits := block.collide_and_get_contacts(pose, dynamic, Transform2D.IDENTITY)
    for p in hits:
        reports.append([p.x, p.y])
    hits = dynamic.collide_with_motion_and_get_contacts(Transform2D.IDENTITY, Vector2.ZERO, ball,
        Transform2D(0, Vector2(0, -12)), Vector2(0, 15))
    for p in hits:
        reports.append([p.x, p.y])

func check_space():
    var space := get_world_2d().direct_space_state
    var point := PhysicsPointQueryParameters2D.new()
    point.collision_mask = 1
    for y in [14, 15, 16, 17, 18, 800]:
        point.position = Vector2(20000, y)
        reports.append([y, space.intersect_point(point).size()])
    ray(Vector2(20000, 0), Vector2(20000, 30), 1)
    ray(Vector2(0, 25), Vector2.ZERO, 1)
    ray(Vector2(0, 25), Vector2.ZERO, 1, true)
    ray(Vector2(0, 17), Vector2.ZERO, 1)
    ray(Vector2.ZERO, Vector2(-30, 0), 2)
    ray(Vector2.ZERO, Vector2(-30, 0), 16)
    var query := PhysicsShapeQueryParameters2D.new()
    query.shape = ball
    query.collision_mask = 1
    query.motion = Vector2(0, 30)
    var times := space.cast_motion(query)
    reports.append([times[0], times[1], space.intersect_shape(query).size()])
    query.motion = Vector2.ZERO
    query.transform = Transform2D(0, Vector2(0, 16))
    var rest := space.get_rest_info(query)
    reports.append([rest.point.x, rest.point.y, rest.normal.x, rest.normal.y, rest.rid == floor_body.get_rid()])
    var result := KinematicCollision2D.new()
    var blocked := actor.test_move(actor.global_transform, Vector2(0, 30), result)
    reports.append([blocked, result.get_travel().y, result.get_position().y, result.get_normal().y,
        result.get_collider() == floor_body, result.get_collider_shape() == $Floor/Surface])
    var wall := actor.move_and_collide(Vector2(-38, 0), true)
    reports.append([wall.get_normal().x, wall.get_position().x, wall.get_travel().x])

func _physics_process(_delta: float):
    tick += 1
    if tick == 1:
        check_shape()
        check_space()
        actor.velocity = Vector2(0, 1800)
        actor.move_and_slide()
        reports.append([actor.is_on_floor(), actor.position.y, actor.velocity.y])
    if tick == 3:
        zone.position = Vector2(-14, 0)
    if tick == 5:
        side.distance = 12.0
        ray(Vector2.ZERO, Vector2(-30, 0), 2)
    if tick == 6:
        $Wall/Side.shape = block
    if tick == 7:
        ray(Vector2.ZERO, Vector2(-30, 0), 2)
        $Wall/Side.shape = side
        # Moving the trigger refreshes the native static overlap pair.
        zone.position = Vector2(-15, 0)
    if tick == 8:
        ray(Vector2.ZERO, Vector2(-30, 0), 2)
    reports.append([tick, zone.overlaps_body(floor_body), zone.overlaps_body($Wall), half.overlaps_area(zone)])
