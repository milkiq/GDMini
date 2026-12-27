extends Node2D

@onready var actor: CharacterBody2D = $Actor
@onready var foot: SeparationRayShape2D = $Actor/Foot.shape
@onready var base: StaticBody2D = $Base
@onready var floor_shape: RectangleShape2D = $Base/Surface.shape
@onready var threshold: Area2D = $Threshold
var tick := 0
var reports: Array = []

func geometry():
    var probe := SeparationRayShape2D.new()
    var box := probe.get_rect()
    reports.append([probe.get_length(), probe.get_slide_on_slope(), box.position.x, box.position.y, box.size.x, box.size.y,
        foot.length, foot.slide_on_slope])
    probe.set_length(12.0)
    var upright := Transform2D.IDENTITY
    var slope := Transform2D(0.4, Vector2(0, 11))
    for slide in [false, true]:
        probe.set_slide_on_slope(slide)
        for motion in [Vector2.ZERO, Vector2(0,-5), Vector2(7,2)]:
            var points := probe.collide_with_motion_and_get_contacts(upright, motion, floor_shape, slope, Vector2.ZERO)
            reports.append([probe.get_slide_on_slope(), points.size(), points[0].x, points[0].y, points[1].x, points[1].y])
    var ball := CircleShape2D.new()
    ball.radius = 2.0
    var segment := SegmentShape2D.new()
    segment.a = Vector2(-20,0)
    segment.b = Vector2(20,0)
    var plane := WorldBoundaryShape2D.new()
    for y in [-3,0,2,3,12,14,15]:
        var pose := Transform2D(0, Vector2(0,y))
        reports.append([y, foot.collide(upright, floor_shape, pose), ball.collide(pose, foot, upright),
            foot.collide(upright, segment, pose), foot.collide(upright, plane, pose)])

func direct():
    var state := get_world_2d().direct_space_state
    var point := PhysicsPointQueryParameters2D.new()
    point.collision_mask = 2
    point.position = Vector2(0, 6)
    var q := PhysicsRayQueryParameters2D.create(Vector2(-4,6), Vector2(4,6), 2)
    reports.append([state.intersect_point(point).size(), state.intersect_ray(q).is_empty()])
    var check := PhysicsShapeQueryParameters2D.new()
    check.shape = foot
    check.collision_mask = 1
    check.motion = Vector2(0,10)
    var limits := state.cast_motion(check)
    var points := state.collide_shape(check)
    reports.append([limits[0], limits[1], state.intersect_shape(check).size(), points.size(), points[0].y, points[1].y])

func movements():
    for slide in [false, true]:
        foot.slide_on_slope = slide
        for y in [0,4,6,8]:
            for force in [false,true]:
                var query := PhysicsTestMotionParameters2D.new()
                query.set_collide_separation_ray_enabled(force)
                query.from = Transform2D(0,Vector2(0,y))
                query.motion = Vector2(0,10)
                query.margin = 0.08
                query.recovery_as_collision = true
                var result := PhysicsTestMotionResult2D.new()
                var hit := PhysicsServer2D.body_test_motion(actor.get_rid(),query,result)
                reports.append([slide, y, query.is_collide_separation_ray_enabled(), hit,
                    result.get_travel().y, result.get_remainder().y, result.get_collision_normal().y,
                    result.get_collision_safe_fraction(), result.get_collision_unsafe_fraction()])
    foot.slide_on_slope = false
    reports.append([actor.test_move(actor.global_transform, Vector2(0,10)), actor.move_and_collide(Vector2(0,10),true)==null])
    actor.apply_floor_snap()
    reports.append([actor.is_on_floor(),actor.position.y,actor.get_floor_normal().y])
    var repeat := PhysicsTestMotionParameters2D.new()
    repeat.collide_separation_ray = true
    repeat.motion = Vector2(0,10)
    var reuse := PhysicsTestMotionResult2D.new()
    var struck := PhysicsServer2D.body_test_motion(actor.get_rid(), repeat, reuse)
    var distance := reuse.get_collision_depth()
    repeat.exclude_bodies = [base.get_rid()]
    reports.append([struck, PhysicsServer2D.body_test_motion(actor.get_rid(), repeat, reuse),
        reuse.get_collider() == null, reuse.get_collider_id() == 0, reuse.get_collider_rid() == base.get_rid(),
        reuse.get_collision_point().y, reuse.get_collision_normal().y, reuse.get_collision_depth() == distance,
        reuse.get_collision_safe_fraction(), reuse.get_collision_unsafe_fraction()])

func _physics_process(_delta: float):
    tick += 1
    if tick == 1:
        geometry()
        direct()
        movements()
    reports.append([tick,threshold.overlaps_body(actor)])
    if tick == 2:
        foot.length = 2.0
