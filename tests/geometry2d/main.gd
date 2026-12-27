extends Node2D

var reports: Array = []

func box(x: float, y: float, w: float, h: float) -> PackedVector2Array:
    return PackedVector2Array([Vector2(x, y), Vector2(x + w, y),
        Vector2(x + w, y + h), Vector2(x, y + h)])

func summarize(polygons: Array[PackedVector2Array]):
    var count := 0
    var holes := 0
    var area := 0.0
    var perimeter := 0.0
    var xx := 0.0
    var yy := 0.0
    for poly in polygons:
        count += poly.size()
        if Geometry2D.is_polygon_clockwise(poly):
            holes += 1
        for i in poly.size():
            var v := poly[i]
            var u := poly[(i + 1) % poly.size()]
            area += v.cross(u)
            perimeter += v.distance_to(u)
            xx += v.x * v.x
            yy += v.y * v.y
    reports.append([polygons.size(), count, holes, area, perimeter, xx, yy])

func points():
    var a := Vector2(1, 1)
    var b := Vector2(7, 4)
    var c := Vector2(-1, 6)
    var d := Vector2(10, -4)
    var square := box(0, 0, 8, 8)
    var hit: Vector2 = Geometry2D.segment_intersects_segment(a, b, c, d)
    var line: Vector2 = Geometry2D.line_intersects_line(a, b - a, c, d - c)
    var pair := Geometry2D.get_closest_points_between_segments(a, b, c, d)
    reports.append([hit.x, hit.y, line.x, line.y, pair[0].x, pair[0].y, pair[1].x, pair[1].y,
        Geometry2D.segment_intersects_segment(a, b, a, b) == null,
        Geometry2D.line_intersects_line(a, b, c, b) == null])
    for i in 57:
        var p := Vector2((i * 19) % 17 - 5, (i * 53) % 13 - 3)
        var r := Geometry2D.get_closest_point_to_segment(p, a, b)
        var s := Geometry2D.get_closest_point_to_segment_uncapped(p, a, b)
        var near := Geometry2D.get_closest_points_between_segments(p, p + Vector2.RIGHT, a, b)
        reports.append([r.x, r.y, s.x, s.y, near[0].x, near[0].y, near[1].x, near[1].y,
            Geometry2D.is_point_in_circle(p, a, 5.0), Geometry2D.segment_intersects_circle(p, c, a, 3.0),
            Geometry2D.is_point_in_polygon(p, square), Geometry2D.point_is_inside_triangle(p, a, b, c)])
    for x in range(-6, 7):
        var cells := Geometry2D.bresenham_line(Vector2i(0, 2), Vector2i(x, -1))
        reports.append([cells.size()])
        for cell in cells:
            reports.append([cell.x, cell.y])

func meshes():
    var shape := PackedVector2Array([Vector2.ZERO, Vector2(8, 0), Vector2(8, 3),
        Vector2(3, 3), Vector2(3, 8), Vector2(0, 8)])
    var hull := Geometry2D.convex_hull(shape)
    for p in hull:
        reports.append([p.x, p.y])
    for id in Geometry2D.triangulate_polygon(shape):
        reports.append([id])
    for id in Geometry2D.triangulate_delaunay(shape):
        reports.append([id])
    summarize(Geometry2D.decompose_polygon_in_convex(shape))
    var atlas := Geometry2D.make_atlas(PackedVector2Array([Vector2(15, 9), Vector2(7, 4), Vector2(5, 20)]))
    var size: Vector2i = atlas["size"]
    var layout: PackedVector2Array = atlas["points"]
    reports.append([size.x, size.y])
    for p in layout:
        reports.append([p.x, p.y])
    for join in 3:
        summarize(Geometry2D.offset_polygon(shape, -1, join))
        summarize(Geometry2D.offset_polygon(shape, 2, join))

func clip():
    var a := box(0, 0, 8, 8)
    for b in [box(4, -2, 8, 6), box(1, 1, 6, 6), box(18, 16, 4, 2), box(8, 0, 3, 8), a]:
        summarize(Geometry2D.intersect_polygons(a, b))
        summarize(Geometry2D.clip_polygons(a, b))
        summarize(Geometry2D.merge_polygons(a, b))
        summarize(Geometry2D.exclude_polygons(a, b))
    var line := PackedVector2Array([Vector2(-2, 3), Vector2(3, 3), Vector2(10, 3)])
    var pieces := Geometry2D.clip_polyline_with_polygon(line, a)
    for piece in pieces:
        for p in piece:
            reports.append([p.x, p.y])
    pieces = Geometry2D.intersect_polyline_with_polygon(line, a)
    for piece in pieces:
        for p in piece:
            reports.append([p.x, p.y])
    for cap in range(1, 5):
        summarize(Geometry2D.offset_polyline(line, 1.0, Geometry2D.JOIN_SQUARE, cap))

func _ready():
    points()
    meshes()
    clip()
