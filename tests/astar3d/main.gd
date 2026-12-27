extends Node3D

var graph := AStar3D.new()
var state := 69191

func sample(n: int) -> int:
    state = (state * 48271) % 2147483647
    return state % n

func _ready():
    graph.add_point(4, Vector3(0, 0, 0))
    graph.add_point(5, Vector3(0, 0, 5))
    graph.add_point(6, Vector3(0, 3, 5))
    graph.add_point(7, Vector3(0, 0, 10))
    graph.connect_points(4, 5)
    graph.connect_points(5, 7, false)
    graph.connect_points(4, 6)
    graph.connect_points(6, 7)
    var first := graph.get_id_path(4, 7)
    var points := graph.get_point_path(4, 7)
    var near := graph.get_closest_position_in_segment(Vector3(2, 0, 4))
    var one := [first, points.size(), points[1].z, near.x, near.y, near.z,
        graph.get_closest_point(Vector3(0, 0, 9)), typeof(first), typeof(points)]
    graph.set_point_weight_scale(5, 2.0)
    one.append(graph.get_id_path(4, 7))
    graph.set_point_disabled(6)
    one.append(graph.get_id_path(7, 4, true))
    print("ROUTE ", JSON.stringify(one))
    for field in range(32):
        graph.clear()
        for i in range(20):
            var xyz := Vector3(sample(16), sample(12), sample(13))
            graph.add_point(i, xyz, sample(12) * 0.25)
        for i in range(50):
            var a := sample(20)
            var b := sample(20)
            if a != b:
                graph.connect_points(a, b, sample(2) == 0)
        for i in range(3):
            graph.set_point_disabled(sample(20))
        var rows := []
        for i in range(16):
            rows.append(graph.get_id_path(sample(20), sample(20), i % 2 == 1))
        print("ROUTE ", JSON.stringify(rows))
    planar()

func planar():
    var road := AStar2D.new()
    road.add_point(1, Vector2(5, 0))
    road.add_point(3, Vector2(5, 3))
    road.connect_points(1, 3)
    var grid := AStarGrid2D.new()
    grid.region = Rect2i(-1, -1, 4, 3)
    grid.cell_size = Vector2(10, 5)
    grid.update()
    grid.set_point_solid(Vector2i.ZERO)
    var snapshots := grid.get_point_data_in_region(Rect2i(0, 0, 2, 1))
    var position2d: Vector2 = snapshots[1].position
    var route := grid.get_point_path(Vector2i(-1, 0), Vector2i(2, 0))
    grid.jumping_enabled = true
    var jumps := grid.get_id_path(Vector2i(-1, 0), Vector2i(2, 0))
    print("ROUTE ", JSON.stringify([road.get_id_path(1, 3), snapshots[0].solid,
        position2d.x, route.size(), route[0].x, jumps.size(), jumps[jumps.size()-1].x]))
