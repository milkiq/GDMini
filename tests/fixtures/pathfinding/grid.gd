extends Node2D

var grid := AStarGrid2D.new()
var length := 0
var origin := Vector2.ZERO
var found := false
var first := Vector2i.ZERO

func _ready():
    grid.region = Rect2i(-2, -1, 9, 6)
    grid.cell_size = Vector2(8.5, 12)
    grid.offset = Vector2(3, -2)
    grid.diagonal_mode = AStarGrid2D.DIAGONAL_MODE_NEVER
    grid.update()
    grid.set_point_solid(Vector2i(2, 1))
    grid.set_point_weight_scale(Vector2i(3, 1), 1.5)
    var path := grid.get_id_path(Vector2i(-1, 0), Vector2i(4, 2))
    length = path.size()
    first = path[0]
    origin = grid.get_point_position(Vector2i(-1, 0))
    found = grid.is_in_boundsv(Vector2i(0, 0))

func open_gate():
    grid.set_point_solid(Vector2i(2, 1), false)

func fresh():
    var other := AStarGrid2D.new()
    return other.is_dirty()
