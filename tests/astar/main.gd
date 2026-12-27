extends Node

var graph := AStar2D.new()
var reports: Array = []
var state := 10527

func sample(n: int) -> int:
    state = (state * 48271) % 2147483647
    return state % n

func graph_queries():
    graph.reserve_space(35)
    for i in [10, 30, 20, 0]:
        graph.add_point(i, Vector2(i, 0))
    graph.set_point_position(20, Vector2(10, 5))
    graph.connect_points(0, 10)
    graph.connect_points(10, 30, false)
    graph.connect_points(0, 20)
    graph.connect_points(20, 30)
    var p := graph.get_closest_position_in_segment(Vector2(8, -1))
    var initial := graph.get_id_path(0, 30)
    var points := graph.get_point_path(0, 30)
    reports.append([initial, points.size(), points[1].x, points[1].y, p.x, p.y,
        graph.get_point_connections(0), graph.get_available_point_id(), graph.get_point_capacity(),
        graph.are_points_connected(30, 10), graph.are_points_connected(30, 10, false),
        graph.get_closest_point(Vector2(20, 0)), typeof(initial), typeof(points)])
    graph.set_point_weight_scale(10, 3.0)
    reports.append([graph.get_id_path(0, 30), graph.get_point_weight_scale(10)])
    graph.set_point_disabled(20)
    graph.add_point(20, Vector2(12, -3))
    graph.disconnect_points(10, 30, false)
    reports.append([graph.get_id_path(0, 30), graph.get_id_path(0, 30, true),
        graph.get_closest_point(Vector2(12, -3)), graph.get_closest_point(Vector2(12, -3), true),
        graph.is_point_disabled(20), graph.get_point_position(20).y])
    graph.set_point_disabled(20, false)
    graph.remove_point(10)
    reports.append([graph.get_point_ids(), graph.get_available_point_id(), graph.has_point(10),
        graph.get_id_path(0, 30), graph.get_point_connections(0), graph.get_point_count()])

func grid_queries():
    var grid := AStarGrid2D.new()
    grid.region = Rect2i(-2, -1, 3, 3)
    grid.size = Vector2i(4, 4)
    grid.offset = Vector2(1, 2)
    grid.cell_size = Vector2(8, 4)
    grid.cell_shape = AStarGrid2D.CELL_SHAPE_ISOMETRIC_DOWN
    grid.update()
    grid.fill_solid_region(Rect2i(-4, -2, 4, 2), true)
    grid.set_point_weight_scale(Vector2i(1, 0), 2.5)
    grid.update()
    var cells := grid.get_point_data_in_region(Rect2i(-1, -2, 4, 3))
    reports.append([grid.get_size().x, grid.region.position.x, cells.size(),
        grid.get_point_data_in_region(Rect2i(10, 10, 1, 2)).size(), typeof(grid.get_point_path(Vector2i.ZERO, Vector2i(1, 0)))])
    for cell in cells:
        var id: Vector2i = cell.id
        var location: Vector2 = cell.position
        reports.append([id.x, id.y, location.x, location.y, cell.solid, cell.weight_scale])
    grid.offset = Vector2(10, 10)
    var before := grid.is_dirty()
    grid.update()
    reports.append([before, grid.is_dirty(), grid.is_point_solid(Vector2i(-1, -1)),
        grid.get_point_weight_scale(Vector2i(1, 0))])

func random_routes():
    for field in range(64):
        graph.clear()
        for i in range(24):
            var here := Vector2(sample(16) - 8, sample(16) - 8)
            graph.add_point(i, here, sample(12) * 0.25)
        for i in range(63):
            var first := sample(24)
            var second := sample(24)
            if first != second:
                graph.connect_points(first, second, sample(3) == 0)
        for i in range(5):
            graph.set_point_disabled(sample(24))
        var routes: Array = []
        for i in range(16):
            var a := sample(24)
            var b := sample(24)
            routes.append(graph.get_id_path(a, b, i % 2 == 1))
        reports.append(routes)

func jump_routes():
    var grid := AStarGrid2D.new()
    grid.jumping_enabled = true
    for field in range(64):
        grid.clear()
        grid.region = Rect2i(-4, -3, 11, 9)
        grid.diagonal_mode = field % 4
        grid.default_compute_heuristic = (field >> 2) % 4
        grid.default_estimate_heuristic = (field >> 4) % 4
        grid.update()
        for y in range(9):
            for x in range(11):
                var id := Vector2i(x - 4, y - 3)
                if sample(5) == 0:
                    grid.set_point_solid(id)
                else:
                    grid.set_point_weight_scale(id, sample(6) * 0.5)
        var routes: Array = []
        for i in range(16):
            var a := Vector2i(sample(11) - 4, sample(9) - 3)
            var b := Vector2i(sample(11) - 4, sample(9) - 3)
            var path: Array = []
            for cell in grid.get_id_path(a, b, i % 2 == 1):
                path.append([cell.x, cell.y])
            routes.append(path)
        reports.append(routes)

func _ready():
    graph_queries()
    grid_queries()
    random_routes()
    jump_routes()
