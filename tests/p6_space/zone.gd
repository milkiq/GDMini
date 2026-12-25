extends NavigationRegion2D

var map: RID
var count: int
var first: Vector2
var baked: int
var changed: int

func _ready() -> void:
    map = get_navigation_map()
    bake_finished.connect(_done)
    navigation_polygon_changed.connect(_changed)

func _done() -> void:
    baked += 1

func _changed() -> void:
    changed += 1

func rebuild(threaded: bool) -> void:
    bake_navigation_polygon(threaded)

func active() -> bool:
    return map.is_valid()

func bounds(shape: Shape2D) -> Rect2:
    return shape.get_rect()

func iteration() -> int:
    return NavigationServer2D.map_get_iteration_id(map)

func nearest(point: Vector2) -> Vector2:
    return NavigationServer2D.map_get_closest_point(map,point)

func route(start: Vector2, target: Vector2, optimize: bool, layers: int) -> PackedVector2Array:
    var result := NavigationServer2D.map_get_path(map,start,target,optimize,layers)
    count = result.size()
    if not result.is_empty():
        first = result[0]
    return result
