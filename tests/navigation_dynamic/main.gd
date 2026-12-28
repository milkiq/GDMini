extends Node2D

@onready var agent: NavigationAgent2D = $Runner/Agent
@onready var obstacle: NavigationObstacle2D = $Obstacle
var east: NavigationRegion2D
var west: RID
var map: RID
var reports: Array = []
var events: Array = []
var tick := 0
var updates := 0
var polygon_updates := 0

func rectangle(width: float) -> PackedVector2Array:
    return PackedVector2Array([Vector2.ZERO, Vector2(width,0), Vector2(width,20), Vector2(0,20)])

func submit_polygon(width: float) -> NavigationPolygon:
    var polygon := NavigationPolygon.new()
    polygon.vertices = rectangle(width)
    polygon.add_polygon(PackedInt32Array([0, 1, 2, 3]))
    return polygon

func changed(id: RID):
    if id == map:
        updates += 1

func velocity(safe: Vector2):
    if tick > 0:
        events.append([tick, safe.x, safe.y, agent.velocity.x])

func inspect_map():
    var route := NavigationServer2D.map_get_path(map, Vector2(5, 10), Vector2(80, 10), true)
    var bounds := NavigationServer2D.region_get_bounds(west)
    var point := NavigationServer2D.region_get_closest_point(west, Vector2(55, 10))
    reports.append([updates, polygon_updates, NavigationServer2D.map_get_iteration_id(map),
        NavigationServer2D.region_get_iteration_id(west), NavigationServer2D.map_get_regions(map).size(),
        bounds.position.x, bounds.size.x, point.x, route.size(), route[route.size()-1].x])

func inspect_avoidance():
    var a := NavigationServer2D.agent_create()
    var b := NavigationServer2D.obstacle_create()
    NavigationServer2D.agent_set_map(a, map)
    NavigationServer2D.agent_set_avoidance_enabled(a, true)
    NavigationServer2D.agent_set_avoidance_callback(a, velocity)
    NavigationServer2D.agent_set_position(a, Vector2(7, 9))
    NavigationServer2D.agent_set_max_speed(a, 87)
    NavigationServer2D.agent_set_avoidance_mask(a, 4)
    NavigationServer2D.obstacle_set_map(b, map)
    NavigationServer2D.obstacle_set_avoidance_enabled(b, true)
    NavigationServer2D.obstacle_set_avoidance_layers(b, 4)
    NavigationServer2D.obstacle_set_vertices(b, rectangle(5))
    NavigationServer2D.map_force_update(map)
    reports.append([NavigationServer2D.agent_get_map(a) == map, NavigationServer2D.agent_has_avoidance_callback(a),
        NavigationServer2D.agent_get_max_speed(a), NavigationServer2D.agent_get_position(a).x,
        NavigationServer2D.agent_get_avoidance_mask(a), NavigationServer2D.obstacle_get_map(b) == map,
        NavigationServer2D.obstacle_get_avoidance_layers(b), NavigationServer2D.obstacle_get_vertices(b).size(),
        NavigationServer2D.map_get_agents(map).size(), NavigationServer2D.map_get_obstacles(map).size()])
    NavigationServer2D.free_rid(a)
    NavigationServer2D.free_rid(b)
    NavigationServer2D.map_force_update(map)

func _ready():
    map = NavigationServer2D.map_create()
    west = NavigationServer2D.region_create()
    NavigationServer2D.map_changed.connect(changed)
    NavigationServer2D.map_set_active(map, true)
    NavigationServer2D.region_set_map(west, map)
    NavigationServer2D.region_set_enter_cost(west, 2)
    NavigationServer2D.region_set_travel_cost(west, 1.5)
    NavigationServer2D.region_set_owner_id(west, get_instance_id())
    NavigationServer2D.region_set_navigation_layers(west, 3)
    var shape := submit_polygon(20)
    NavigationServer2D.region_set_navigation_polygon(west, shape)
    reports.append([NavigationServer2D.get_maps().size(), NavigationServer2D.map_is_active(map),
        NavigationServer2D.map_get_iteration_id(map), NavigationServer2D.map_get_regions(map).size()])
    NavigationServer2D.map_force_update(map)
    inspect_map()
    shape.vertices = rectangle(30)
    shape.emit_changed()
    NavigationServer2D.map_force_update(map)
    inspect_map()
    NavigationServer2D.region_set_navigation_polygon(west, shape)
    NavigationServer2D.map_force_update(map)
    inspect_map()
    east = NavigationRegion2D.new()
    east.position = Vector2(30, 0)
    east.set_navigation_map(map)
    east.navigation_polygon_changed.connect(func(): polygon_updates += 1)
    var patch := submit_polygon(20)
    patch.add_outline(rectangle(12))
    patch.add_outline_at_index(rectangle(18), 0)
    patch.set_outline(1, rectangle(16))
    patch.remove_outline(0)
    east.navigation_polygon = patch
    east.travel_cost = 2.5
    add_child(east)
    NavigationServer2D.map_force_update(map)
    inspect_map()
    patch.vertices = rectangle(35)
    NavigationServer2D.map_force_update(map)
    inspect_map()
    patch.emit_changed()
    NavigationServer2D.map_force_update(map)
    inspect_map()
    var q := NavigationPathQueryParameters2D.new()
    var result := NavigationPathQueryResult2D.new()
    q.map = map
    q.start_position = Vector2(5, 10)
    q.target_position = Vector2(55, 10)
    NavigationServer2D.query_path(q, result)
    reports.append([NavigationServer2D.region_get_map(west) == map, NavigationServer2D.region_get_enter_cost(west),
        NavigationServer2D.region_get_travel_cost(west), NavigationServer2D.region_get_navigation_layers(west),
        NavigationServer2D.region_owns_point(west, Vector2(2, 8)), result.path_owner_ids[0] == get_instance_id(),
        result.path_owner_ids[result.path_owner_ids.size()-1] == east.get_instance_id(), patch.get_outline(0)[1].x])
    inspect_avoidance()
    agent.set_navigation_map(map)
    obstacle.set_navigation_map(map)
    agent.target_position = Vector2(55, 10)
    agent.velocity = Vector2(150, 0)
    agent.velocity_computed.connect(velocity)
    agent.path_changed.connect(func(): events.append(["path", tick]))
    NavigationServer2D.map_force_update(map)
    reports.append([NavigationServer2D.map_get_agents(map).size(), NavigationServer2D.map_get_obstacles(map).size(),
        NavigationServer2D.obstacle_get_radius(obstacle.get_rid()), agent.get_navigation_map() == map])

func _physics_process(_delta):
    tick += 1
    if tick == 2:
        east.enabled = false
    if tick == 3:
        agent.set_avoidance_mask_value(1, false)
        east.enabled = true
    if tick == 4:
        east.position = Vector2(90, 0)
    if tick == 5:
        agent.velocity = Vector2(5, 12)
        NavigationServer2D.region_set_transform(west, Transform2D(0, Vector2(-5, 0)))
    if tick == 6:
        remove_child(east)
        east.queue_free()
    if tick <= 7:
        var final := agent.get_final_position()
        reports.append([tick, final.x, updates, NavigationServer2D.map_get_regions(map).size(),
            NavigationServer2D.region_get_transform(west).origin.x])
    if tick == 8:
        agent.avoidance_enabled = false
        agent.set_navigation_map(get_world_2d().navigation_map)
        obstacle.set_navigation_map(get_world_2d().navigation_map)
        NavigationServer2D.free_rid(west)
        NavigationServer2D.map_force_update(map)
        reports.append([updates, NavigationServer2D.map_get_regions(map).size(),
            NavigationServer2D.map_get_agents(map).size(), NavigationServer2D.map_get_obstacles(map).size()])
        NavigationServer2D.free_rid(map)
        NavigationServer2D.map_force_update(get_world_2d().navigation_map)
        reports.append([NavigationServer2D.get_maps().size()])
