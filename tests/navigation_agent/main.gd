extends Node2D

@onready var west: NavigationRegion2D = $West
@onready var east: NavigationRegion2D = $East
@onready var actor: Node2D = $Actor
@onready var agent: NavigationAgent2D = $Actor/Agent
var events: Array = []
var reports: Array = []
var tick := 0
var callbacks := 0

func waypoint(data: Dictionary):
    var p: Vector2 = data.position
    events.append(["waypoint", tick, p.x, p.y, data.size(), data.get("owner") == west,
        data.get("rid") == west.get_rid(), data.get("type", -1)])

func _ready():
    agent.path_changed.connect(func(): events.append(["path", tick]))
    agent.waypoint_reached.connect(waypoint)
    agent.target_reached.connect(func(): events.append(["target", tick]))
    agent.navigation_finished.connect(func(): events.append(["finish", tick]))

func completed():
    callbacks += 1

func route(q: NavigationPathQueryParameters2D, result: NavigationPathQueryResult2D):
    NavigationServer2D.query_path(q, result)
    var positions := result.path
    var regions := result.path_rids
    var ids := result.path_owner_ids
    var labels := result.path_types
    var row := [positions.size(), result.path_length, regions.size(), ids.size(), labels.size()]
    for i in range(positions.size()):
        row.append(positions[i].x)
        row.append(positions[i].y)
        if regions.size() > i:
            row.append(regions[i] == west.get_rid())
        if ids.size() > i:
            row.append(ids[i] == west.get_instance_id())
    reports.append(row)

func server(map: RID):
    var bounds := east.get_bounds()
    var owner := NavigationServer2D.map_get_closest_point_owner(map, Vector2(95, 45))
    reports.append([agent.get_navigation_map() == map, west.get_navigation_map() == map,
        owner == east.get_rid(), NavigationServer2D.map_get_regions(map).size(),
        NavigationServer2D.map_get_agents(map).size(), bounds.position.x, bounds.size.x, bounds.size.y])
    var q := NavigationPathQueryParameters2D.new()
    var result := NavigationPathQueryResult2D.new()
    q.map = map
    q.start_position = Vector2(5, 5)
    q.target_position = Vector2(155, 95)
    for mode in range(3):
        q.path_postprocessing = mode
        route(q, result)
    q.path_postprocessing = NavigationPathQueryParameters2D.PATH_POSTPROCESSING_CORRIDORFUNNEL
    q.simplify_path = true
    q.simplify_epsilon = 0.5
    route(q, result)
    q.simplify_path = false
    q.path_return_max_length = 36.0
    route(q, result)
    q.path_return_max_length = 0.0
    q.path_return_max_radius = 36.0
    route(q, result)
    q.path_return_max_radius = 0.0
    q.excluded_regions = [east.get_rid()]
    route(q, result)
    q.excluded_regions = []
    q.included_regions = [east.get_rid()]
    route(q, result)
    q.included_regions = []
    for i in range(7):
        q.path_search_max_polygons = i
        route(q, result)
    q.path_search_max_polygons = 4096
    for d in [1, 15, 35, 55, 75]:
        q.path_search_max_distance = d
        route(q, result)
    q.path_search_max_distance = 0.0
    q.metadata_flags = NavigationPathQueryParameters2D.PATH_METADATA_INCLUDE_OWNERS
    route(q, result)
    NavigationServer2D.query_path(q, result, completed)
    var simple := NavigationServer2D.simplify_path(result.path, 0.5)
    result.reset()
    reports.append([callbacks, simple.size(), result.path.size(), result.path_length])

func inspect_agent():
    var next := agent.get_next_path_position()
    var final := agent.get_final_position()
    var result := agent.get_current_navigation_result()
    reports.append([tick, next.x, next.y, final.x, final.y, agent.distance_to_target(),
        agent.is_target_reachable(), agent.is_navigation_finished(), agent.is_target_reached(),
        agent.get_current_navigation_path_index(), agent.get_current_navigation_path().size(),
        agent.get_path_length(), result.path_rids.size()])

func _physics_process(_delta):
    if tick == 0:
        var map := get_world_2d().navigation_map
        if NavigationServer2D.map_get_iteration_id(map) == 0:
            return
        var warm := NavigationServer2D.map_get_path(map, Vector2(5, 5), Vector2(155, 95), true)
        if warm.is_empty() or warm[warm.size() - 1].x < 150:
            return
        server(map)
        inspect_agent()
        agent.target_position = Vector2(75, 55)
    tick += 1
    if tick == 2:
        actor.position = Vector2(20, 20)
    if tick == 3:
        actor.position = Vector2(40, 40)
    if tick == 4:
        actor.position = Vector2(75, 55)
    if tick == 5:
        actor.position = Vector2(42, 42)
    if tick == 6:
        agent.target_position = Vector2(75, 55)
    if tick == 7:
        actor.position = Vector2(10, 10)
    if tick == 8:
        agent.target_position = Vector2(30, -40)
    if tick == 9:
        actor.position = Vector2(30, 0)
    if tick == 10:
        agent.navigation_layers = 2
        agent.target_position = Vector2(20, 4)
    if tick == 11:
        agent.set_navigation_layer_value(1, true)
        agent.path_metadata_flags = NavigationPathQueryParameters2D.PATH_METADATA_INCLUDE_NONE
        agent.target_position = Vector2(25, 5)
    if tick == 12:
        actor.position = Vector2(25, 5)
    inspect_agent()
