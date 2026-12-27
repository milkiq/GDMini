extends Node3D

@onready var hero: CharacterBody3D = $Hero
@onready var sensor: Area3D = $Sensor
@onready var beam: RayCast3D = $Hero/Beam
@onready var sweep: ShapeCast3D = $Sweep
var tick := 0
var events: Array = []

func _ready():
    sensor.body_entered.connect(func(body): events.append(["enter", tick, body.name]))
    sensor.body_exited.connect(func(body): events.append(["exit", tick, body.name]))
    sensor.body_shape_entered.connect(func(rid, body, other, own):
        events.append(["shape+", tick, rid == body.get_rid(), other, own]))
    sensor.body_shape_exited.connect(func(rid, body, other, own):
        events.append(["shape-", tick, rid == body.get_rid(), other, own]))

func probes():
    var space := get_world_3d().direct_space_state
    var floor_node: StaticBody3D = $Floor
    var before := hero.global_position
    var collision := hero.move_and_collide(Vector3.DOWN, true)
    var check := KinematicCollision3D.new()
    var test := hero.test_move(hero.global_transform, Vector3.DOWN, check)
    var move := PhysicsTestMotionParameters3D.new()
    move.from = hero.global_transform
    move.motion = Vector3.DOWN
    var result := PhysicsTestMotionResult3D.new()
    var server := PhysicsServer3D.body_test_motion(hero.get_rid(), move, result)
    var movement := [hero.global_position == before, collision.get_collider() == floor_node,
        collision.get_collider_shape() == $Floor/Shape, collision.get_local_shape() == $Hero/Shape,
        collision.get_normal().y, collision.get_travel().y, collision.get_remainder().y,
        test, check.get_collider_id() == floor_node.get_instance_id(), server, result.get_collision_normal().y]
    var query := PhysicsRayQueryParameters3D.create(Vector3(-2, 4, 0), Vector3(-2, -3, 0), 1)
    var record := PhysicsIntersectRayResult3D.new()
    var defaults := [record.collider_id, record.collider_shape, record.collider_face_index, record.normal.y]
    var first := space.intersect_ray(query)
    var rays := [first.collider.name, first.position.y, first.normal.y, first.rid == floor_node.get_rid(),
        space.intersect_ray_into(query, record), record.get_collider() == floor_node]
    query.exclude = [floor_node.get_rid()]
    rays.append(space.intersect_ray(query).is_empty())
    rays.append(space.intersect_ray_into(query, record))
    rays.append([record.collider == floor_node, record.normal.y, record.collider_rid == floor_node.get_rid(), defaults])
    query.exclude = []
    for x in [-6.0, -9.0, -11.0]:
        query.from = Vector3(x, 3, 0)
        query.to = Vector3(x, -12, 0)
        query.collision_mask = 8 if x == -11.0 else 4
        var hit := space.intersect_ray(query)
        rays.append([hit.collider.name, hit.shape, hit.position.y, hit.normal.y])
    var point := PhysicsPointQueryParameters3D.new()
    point.position = Vector3(0, 1, 0)
    point.collide_with_areas = true
    point.collide_with_bodies = false
    var points := space.intersect_point(point)
    var area := [points.size(), points[0].collider == sensor, points[0].shape]
    var shape := PhysicsShapeQueryParameters3D.new()
    shape.shape_rid = sweep.shape.get_rid()
    area.append([shape.shape == sweep.shape, shape.shape_rid == sweep.shape.get_rid()])
    shape.transform = sweep.global_transform
    shape.motion = sweep.target_position
    var fractions := space.cast_motion(shape)
    var cast := PhysicsCastMotionResult3D.new()
    area.append([cast.safe_fraction, cast.unsafe_fraction, space.cast_motion_into(shape, cast),
        cast.safe_fraction < 1.0, cast.unsafe_fraction < 1.0])
    sweep.force_shapecast_update()
    var shapes := [fractions[0], fractions[1], sweep.get_collider(0) == floor_node,
        sweep.get_collision_normal(0).y, sweep.get_collision_point(0).y, sweep.get_collision_count()]
    shape.transform = Transform3D(Basis(), Vector3(-2, 0.45, 0))
    shape.motion = Vector3.ZERO
    var overlap := space.intersect_shape(shape)
    var rest := space.get_rest_info(shape)
    var pair := space.collide_shape(shape)
    shapes.append([overlap.size(), overlap[0].collider.name, rest.normal.y, rest.point.y, pair[0].y, pair[1].y])
    var contact := PhysicsGetRestInfoResult3D.new()
    var many := PhysicsIntersectShapeResult3D.new()
    shapes.append([many.max_intersections, space.intersect_shape_into(shape, many), many.get_intersection_count(),
        space.get_rest_info_into(shape, contact), contact.normal.y, contact.collider_rid == floor_node.get_rid()])
    shape.collision_mask = 0
    shapes.append([space.intersect_shape_into(shape, many), many.get_intersection_count(),
        space.get_rest_info_into(shape, contact), contact.normal.y, contact.collider_rid == floor_node.get_rid(),
        space.cast_motion_into(shape, cast), cast.safe_fraction, cast.unsafe_fraction])
    print("P3D ", JSON.stringify([movement, rays, area, shapes, ProjectSettings.get_setting("physics/3d/default_gravity")]))

func _physics_process(_delta):
    tick += 1
    if tick == 1:
        probes()
    hero.velocity = Vector3(12, -3, 0)
    if tick == 11:
        hero.velocity.y = 12
    if tick == 12:
        hero.velocity = Vector3(-10, -5, 0)
    var moved := hero.move_and_slide()
    print("P3D ", JSON.stringify([tick, hero.global_position.x, hero.global_position.y, hero.velocity.x,
        hero.velocity.y, hero.get_gravity().y, moved, hero.is_on_floor(), hero.is_on_wall(),
        beam.is_colliding(), sensor.has_overlapping_bodies(), sensor.overlaps_body(hero)]))
    if tick == 13:
        print("P3D ", JSON.stringify(events))
        get_tree().quit()
