extends Node2D

@onready var actor: CharacterBody2D = $Actor
@onready var wall: StaticBody2D = $Wall
@onready var ray: RayCast2D = $Actor/Ray
@onready var cast: ShapeCast2D = $Cast
@onready var area: Area2D = $Area
var tick := 0
var reports: Array = []

func rays():
    var world := get_world_2d()
    var state := world.direct_space_state
    var excluded: Array[RID] = [actor.get_rid()]
    var q := PhysicsRayQueryParameters2D.create(Vector2.ZERO, Vector2(200, 0), 3, excluded)
    var buffer := PhysicsIntersectRayResult2D.new()
    var hit := state.intersect_ray(q)
    reports.append([world == get_viewport().find_world_2d(), world.space.is_valid(), wall.get_rid().get_id() > 0,
        hit.collider == wall, hit.shape, hit.position.x, hit.normal.x,
        hit.rid == wall.get_rid(), hit.collider_id == wall.get_instance_id(),
        state.intersect_ray_into(q, buffer), buffer.collider == wall, buffer.position.x, buffer.collider_shape])
    q.exclude = [wall.get_rid()]
    reports.append([state.intersect_ray(q).is_empty(), state.intersect_ray_into(q, buffer), buffer.collider == null])
    q.exclude = []
    q.collision_mask = 1
    for y in [40, 80, 120]:
        q.from = Vector2(0, y)
        q.to = Vector2(200, y)
        var row := state.intersect_ray(q)
        reports.append([row.collider == wall, row.shape, row.position.x, row.normal.x])
    q.from = Vector2.ZERO
    q.to = Vector2(200, 0)
    q.collision_mask = 4
    q.collide_with_areas = true
    q.collide_with_bodies = false
    var sensor := state.intersect_ray(q)
    q.from = Vector2(35, 0)
    q.hit_from_inside = true
    var inside := state.intersect_ray(q)
    reports.append([sensor.collider == area, sensor.position.x, inside.position.x, inside.normal.x])
    ray.force_raycast_update()
    reports.append([ray.is_colliding(), ray.get_collider() == wall, ray.get_collider_shape(),
        ray.get_collider_rid() == wall.get_rid(), ray.get_collision_normal().x, ray.get_collision_point().x])
    ray.add_exception(wall)
    ray.force_raycast_update()
    reports.append([ray.is_colliding(), ray.get_collider() == null])
    ray.clear_exceptions()
    ray.set_collision_mask_value(3, true)
    ray.collide_with_areas = true
    ray.force_raycast_update()
    reports.append([ray.get_collision_mask_value(3), ray.get_collider() == area])
    ray.remove_exception_rid(wall.get_rid())

func points():
    var state := get_world_2d().direct_space_state
    var q := PhysicsPointQueryParameters2D.new()
    q.position = Vector2(35, 0)
    q.collide_with_areas = true
    q.collide_with_bodies = false
    var hits := state.intersect_point(q, 1)
    var out := PhysicsIntersectPointResult2D.new()
    out.max_intersections = 1
    reports.append([hits.size(), hits[0].collider == area, state.intersect_point_into(q, out),
        out.get_intersection_count(), out.get_collider(0) == area, out.get_collider_shape(0)])
    q.exclude = [area.get_rid()]
    reports.append([state.intersect_point_into(q, out), out.get_intersection_count()])

func shapes():
    var state := get_world_2d().direct_space_state
    var q := PhysicsShapeQueryParameters2D.new()
    q.shape = cast.shape
    q.collision_mask = 1
    var result := PhysicsCastMotionResult2D.new()
    for x in [81, 100, 120, 135, 160, 172, 199, 200, 240, 320, 599, 1500, 4000, 10000]:
        q.motion = Vector2(x, 0)
        var f := state.cast_motion(q)
        reports.append([f[0], f[1], state.cast_motion_into(q, result), result.safe_fraction, result.unsafe_fraction])
    cast.force_shapecast_update()
    reports.append([cast.is_colliding(), cast.get_collision_count(), cast.get_collision_normal(0).x,
        cast.get_collision_point(0).x, cast.get_collider(0) == wall, cast.get_collider_shape(0),
        cast.get_closest_collision_safe_fraction(), cast.get_closest_collision_unsafe_fraction()])
    q.motion = Vector2.ZERO
    q.transform = Transform2D(0.0, Vector2(81, 0))
    var overlap := state.intersect_shape(q)
    var rest := state.get_rest_info(q)
    var contacts := state.collide_shape(q)
    reports.append([overlap.size(), overlap[0].shape, rest.normal.x, rest.point.x, contacts.size(),
        contacts[0].x, contacts[1].x, q.shape_rid == cast.shape.get_rid()])
    var a := PhysicsIntersectShapeResult2D.new()
    var b := PhysicsCollideShapeResult2D.new()
    var c := PhysicsGetRestInfoResult2D.new()
    reports.append([state.intersect_shape_into(q, a), a.get_collider(0) == wall,
        state.collide_shape_into(q, b), b.get_point_on_queried_shape(0).x, b.get_point_on_colliding_shape(0).x,
        state.get_rest_info_into(q, c), c.collider_rid == wall.get_rid(), c.normal.x])
    var box := RectangleShape2D.new()
    box.size = Vector2(20, 20)
    var disk := CircleShape2D.new()
    disk.radius = 10
    var pair := disk.collide_and_get_contacts(q.transform, box, wall.global_transform)
    reports.append([disk.collide(q.transform, box, wall.global_transform), pair.size(), pair[0].x, pair[1].x,
        disk.collide_with_motion(Transform2D.IDENTITY, Vector2(200, 0), box, wall.global_transform, Vector2.ZERO)])

func moves():
    var out := KinematicCollision2D.new()
    var motion := Vector2(160, 0)
    var test := actor.test_move(actor.global_transform, motion, out)
    var hit := actor.move_and_collide(motion, true)
    reports.append([test, out.get_collider() == wall, out.get_collider_id() == wall.get_instance_id(),
        out.get_collider_rid() == wall.get_rid(), out.get_normal().x, out.get_collider_shape_index(),
        out.get_local_shape() == null, hit.get_local_shape() == $Actor/Box, hit.get_normal().x, actor.position.x])
    actor.add_collision_exception_with(wall)
    reports.append([actor.get_collision_exceptions().size(), actor.test_move(actor.global_transform, motion, out),
        out.get_collider() == null, out.get_travel().x, actor.move_and_collide(motion, true) == null])
    actor.remove_collision_exception_with(wall)
    reports.append([actor.get_collision_exceptions().size(), actor.test_move(actor.global_transform, motion)])
    var owner := wall.shape_find_owner(hit.get_collider_shape_index())
    reports.append([wall.get_shape_owners().size(), wall.shape_owner_get_owner(owner) == $Wall/Box,
        wall.shape_owner_get_shape_count(owner), wall.shape_owner_get_shape_index(owner, 0),
        wall.is_shape_owner_disabled(wall.shape_find_owner(0))])
    var raw := PhysicsShapeQueryParameters2D.new()
    raw.shape_rid = cast.shape.get_rid()
    raw.transform = Transform2D(0.0, Vector2(81, 0))
    reports.append([raw.shape == null, raw.shape_rid == cast.shape.get_rid(),
        get_world_2d().direct_space_state.intersect_shape(raw).size()])

func _physics_process(_delta):
    tick += 1
    if tick == 1:
        rays()
        points()
        shapes()
        moves()
    if tick < 4:
        actor.velocity = Vector2(1, 0)
        actor.move_and_slide()
        reports.append([tick, actor.get_gravity().y, ray.is_colliding(), cast.is_colliding(), actor.get_gravity().x])
