extends Node2D

@onready var road: Path2D = $Road
@onready var cart: PathFollow2D = $Road/Cart
var reports: Array = []
var changes := 0

func changed():
    changes += 1

func record(follow: PathFollow2D):
    reports.append([follow.progress, follow.progress_ratio, follow.position.x, follow.position.y,
        follow.rotation, follow.scale.x, follow.scale.y, follow.rotates, follow.cubic_interp, follow.loop])

func sample_curve(c: Curve2D):
    reports.append([c.point_count, c.bake_interval, c.get_baked_length(), c.get_baked_points().size()])
    for index in c.get_point_count():
        var point := c.get_point_position(index)
        var before := c.get_point_in(index)
        var after := c.get_point_out(index)
        reports.append([point.x, point.y, before.x, before.y, after.x, after.y])
    for i in 31:
        var d := (i - 2.0) / 26.0
        var point := c.samplef(d * (c.point_count - 1))
        var value := c.sample(0, d)
        var offset := c.get_baked_length() * d
        var frame := c.sample_baked_with_rotation(offset, true)
        var linear := c.sample_baked(offset)
        reports.append([point.x, point.y, value.x, value.y, frame.origin.x, frame.origin.y,
            frame.x.x, frame.x.y, linear.x, linear.y])
    var probe := Vector2(16, 8)
    var nearest := c.get_closest_point(probe)
    reports.append([nearest.x, nearest.y, c.get_closest_offset(probe)])
    var adaptive := c.tessellate(4, 3.0)
    var even := c.tessellate_even_length(6, 6.0)
    reports.append([adaptive.size(), even.size()])
    for p in adaptive:
        reports.append([p.x, p.y])
    for p in even:
        reports.append([p.x, p.y])

func defaults():
    var region := NavigationRegion2D.new()
    var poly := CollisionPolygon2D.new()
    var p := Path2D.new()
    var c := Curve2D.new()
    var f := PathFollow2D.new()
    reports.append([region.enabled, region.use_edge_connections, region.navigation_layers,
        region.navigation_polygon == null, region.is_baking(), region.get_rid().is_valid()])
    reports.append([poly.disabled, poly.build_mode, poly.polygon.size(), p.curve == null,
        c.point_count, c.bake_interval, c.get_baked_length(), c.get_baked_points().size()])
    record(f)
    add_child(region)
    var wall := StaticBody2D.new()
    add_child(wall)
    wall.add_child(poly)
    poly.polygon = PackedVector2Array([Vector2(4, 4), Vector2(20, 4), Vector2(20, 16), Vector2(4, 16)])
    reports.append([poly.get_polygon().size(), wall.get_shape_owners().size()])
    c.changed.connect(changed)
    c.point_count = 2
    c.set_point_position(0, Vector2(0, 0))
    c.set_point_position(1, Vector2(10, 10))
    c.add_point(Vector2(10, 0), Vector2.ZERO, Vector2.ZERO, 1)
    p.curve = c
    f.progress = 15
    f.h_offset = 2
    f.v_offset = 1
    f.scale = Vector2(2, 3)
    p.add_child(f)
    add_child(p)
    record(f)
    for d in [-20, -5, 0, 10, 12, 20, 21, 40]:
        f.progress = d
        record(f)
    f.progress_ratio = 0.75
    f.rotates = false
    record(f)
    f.rotation = 0.6
    f.progress = 4
    record(f)
    f.loop = false
    f.progress_ratio = 2
    record(f)
    f.rotates = true
    f.set_progress(15)
    c.set_point_position(2, Vector2(20, 0))
    record(f)
    c.remove_point(1)
    c.set_point_in(1, Vector2(-4, 8))
    c.set_point_out(0, Vector2(8, -3))
    c.set_bake_interval(3)
    record(f)
    reports.append([changes])
    sample_curve(c)
    c.clear_points()
    reports.append([changes, c.point_count])

func _ready():
    defaults()
    record(cart)
    sample_curve(road.curve)
    for i in 19:
        cart.progress_ratio = i / 18.0
        record(cart)
    cart.set_cubic_interpolation(false)
    cart.progress = 10
    record(cart)
    road.curve.set_point_position(0, Vector2(6, 14))
    record(cart)
    sample_curve(road.curve)
