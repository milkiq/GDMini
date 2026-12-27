extends TileMapLayer

var reports: Array = []
var tick := 0
@onready var actor: CharacterBody2D = $Actor

func patterns():
    var home := Vector2i(-3, 2)
    for p in get_surrounding_cells(home):
        reports.append([p.x, p.y])
    var diagonal := get_neighbor_cell(home, TileSet.CELL_NEIGHBOR_TOP_RIGHT_CORNER)
    reports.append([diagonal.x, diagonal.y])
    var saved := tile_set.get_pattern(0)
    set_cell(Vector2i(-2, 3), 11, Vector2i.ZERO)
    set_pattern(home, saved)
    reports.append([tile_set.get_patterns_count(), saved.get_used_cells().size(), saved.has_cell(Vector2i(1, 1)),
        get_cell_source_id(home), get_cell_source_id(Vector2i(-2, 3)), get_used_cells_by_id(7).size()])
    var selected: Array[Vector2i] = [home, Vector2i(-2, 2), Vector2i(-3, 3)]
    var copy := get_pattern(selected)
    var mapped := map_pattern(Vector2i(1, 2), Vector2i(1, 0), copy)
    reports.append([copy.get_size().x, copy.get_size().y, copy.get_used_cells().size(),
        copy.get_cell_source_id(Vector2i.ZERO), copy.get_cell_source_id(Vector2i(0, 1)), mapped.x, mapped.y])
    var custom := TileMapPattern.new()
    custom.set_cell(Vector2i(2, 3), 7, Vector2i(1, 1), 4096)
    custom.set_cell(Vector2i(0, 0), 11, Vector2i.ZERO, 0)
    var stored := tile_set.add_pattern(custom)
    reports.append([stored, tile_set.get_patterns_count(), custom.is_empty(), custom.get_size().x,
        custom.get_size().y, custom.get_cell_alternative_tile(Vector2i(2, 3))])
    custom.remove_cell(Vector2i(2, 3), true)
    tile_set.remove_pattern(stored)
    reports.append([custom.get_size().x, custom.get_size().y, tile_set.get_patterns_count()])
    clear()

func graphics():
    var a := tile_set.get_source(11) as TileSetAtlasSource
    var b := tile_set.get_source(12) as TileSetAtlasSource
    var uv := Vector2i.ZERO
    reports.append([a.get_tile_animation_frames_count(uv), a.get_tile_texture_region(uv, 1).position.x,
        b.get_tile_animation_frames_count(uv), b.get_tile_animation_columns(uv),
        b.get_tile_animation_frame_duration(uv, 1), b.get_tile_animation_total_duration(uv),
        b.get_tile_animation_speed(uv), b.get_tile_animation_mode(uv)])
    for i in range(4):
        var region := b.get_tile_texture_region(uv, i)
        reports.append([region.position.x, region.position.y, region.size.x, region.size.y])
    reports.append([b.get_tile_at_coords(Vector2i(1, 1)) == Vector2i.ZERO,
        b.get_next_alternative_tile_id(uv), tile_set.get_next_source_id()])
    set_cell(Vector2i(0, 0), 11, uv)
    set_cell(Vector2i(1, 0), 12, uv)
    var data := get_tile_map_data_as_array()
    clear()
    set_cell(Vector2i(10, 0), 11, uv)
    set_tile_map_data_from_array(data)
    erase_cell(Vector2i.ZERO)
    set_cell(Vector2i.ZERO, 11, uv)
    reports.append([data.size(), get_cell_source_id(Vector2i.ZERO), get_cell_source_id(Vector2i(1, 0)),
        tile_map_data.size(), get_used_cells()[0].x, get_cell_tile_data(Vector2i(10, 0)) == null])

func metadata():
    var tile := get_cell_tile_data(Vector2i(0, 2))
    var current: Vector2 = tile.get_custom_data("current")
    var inventory: Dictionary = tile.get_custom_data("drop")
    var points := tile.get_collision_polygon_points(0, 0)
    reports.append([tile_set.get_custom_data_layers_count(), tile_set.get_custom_data_layer_name(1),
        tile_set.get_custom_data_layer_by_name("kind"), tile_set.has_custom_data_layer_by_name("current"),
        tile.has_custom_data("unknown"), tile.get_custom_data("kind"), tile.get_custom_data_by_layer_id(1),
        current.x, current.y, inventory.name, inventory.count, tile.probability, tile.y_sort_origin])
    reports.append([tile_set.get_terrain_sets_count(), tile_set.get_terrains_count(0), tile_set.get_terrain_name(0, 0),
        tile_set.get_terrain_color(0, 0).g, tile.terrain, tile.terrain_set,
        tile.get_terrain_peering_bit(TileSet.CELL_NEIGHBOR_RIGHT_SIDE),
        tile.is_valid_terrain_peering_bit(TileSet.CELL_NEIGHBOR_BOTTOM_SIDE)])
    reports.append([tile.get_collision_polygons_count(0), tile.is_collision_polygon_one_way(0, 0),
        tile.get_collision_polygon_one_way_margin(0, 0), points.size(), points[0].x, points[1].y, points[2].x])

func _ready():
    patterns()
    graphics()
    for i in range(8):
        set_cell(Vector2i(i, 2), 7, Vector2i(1, 1), i * 4096)
    set_cell(Vector2i(-2, 3), 7, Vector2i(0, 1))
    reports.append([get_used_cells_by_id(7, Vector2i(1, 1)).size(),
        get_used_cells_by_id(7, Vector2i(1, 1), 4096).size(), get_used_cells_by_id(-1, Vector2i(0, 1)).size()])
    metadata()
    for i in range(8):
        set_cell(Vector2i(i, 7), 13, Vector2i(0, 0), i * 4096)
    set_cell(Vector2i(0, 5), 13, Vector2i(1, 0))
    set_cell(Vector2i(2, 5), 13, Vector2i(2, 0))
    set_cell(Vector2i(4, 5), 13, Vector2i(3, 0))
    update_internals()

func occupancy(actor: Vector2, delta: Vector2):
    var space := get_world_2d().direct_space_state
    var q := PhysicsPointQueryParameters2D.new()
    q.position = actor + delta
    q.collision_mask = 8
    var hits := space.intersect_point(q, 1)
    if hits.is_empty():
        reports.append([false])
        return
    var rid: RID = hits[0].rid
    var coords := get_coords_for_body_rid(rid)
    q.exclude = [rid]
    reports.append([hits[0].collider == self, has_body_rid(rid), coords.x, coords.y, space.intersect_point(q).is_empty()])

func surfaces():
    var ledge := get_cell_tile_data(Vector2i(0, 7))
    var belt := get_cell_tile_data(Vector2i(0, 5))
    var spin := get_cell_tile_data(Vector2i(2, 5))
    reports.append([tile_set.get_physics_layer_collision_priority(0), ledge.is_collision_polygon_one_way(0, 0),
        ledge.get_collision_polygon_one_way_margin(0, 0), belt.get_constant_linear_velocity(0).x,
        spin.get_constant_angular_velocity(0)])
    for i in range(8):
        var p := Vector2i(i, 7)
        var c := map_to_local(p)
        var diff := Vector2(0, 3.5)
        if is_cell_transposed(p):
            diff.y = 5.5
        var down := actor.test_move(Transform2D(0, c - diff), Vector2(0, 2))
        var up := actor.test_move(Transform2D(0, c + diff), Vector2(0, -2))
        reports.append([i, down, up])
    var ramp := map_to_local(Vector2i(4, 5))
    reports.append([actor.test_move(Transform2D(0, ramp - Vector2(0, 3)), Vector2(0, 2)),
        actor.test_move(Transform2D(0, ramp + Vector2(0, 4)), Vector2(0, -2))])
    for x in [0, 2]:
        var center := map_to_local(Vector2i(x, 5))
        var hit := KinematicCollision2D.new()
        var collided := actor.test_move(Transform2D(0, center - Vector2(0, 5)), Vector2(0, 4), hit)
        var velocity := hit.get_collider_velocity()
        var delta := hit.get_position() - center
        if x == 0:
            reports.append([collided, has_body_rid(hit.get_collider_rid()), velocity.x, velocity.y])
        else:
            reports.append([collided, has_body_rid(hit.get_collider_rid()),
                absf(velocity.x + delta.y * 2) < 0.001, absf(velocity.y - delta.x * 2) < 0.001])

func _physics_process(_delta):
    tick += 1
    if tick == 3:
        for i in range(8):
            var p := Vector2i(i, 2)
            var inside := Vector2(0, 0.25)
            if is_cell_transposed(p):
                inside = Vector2(0.25, 0)
            if is_cell_flipped_h(p):
                inside.x = -inside.x
            if is_cell_flipped_v(p):
                inside.y = -inside.y
            occupancy(map_to_local(p), inside)
            occupancy(map_to_local(p), inside * -1.0)
        occupancy(map_to_local(Vector2i(-2, 3)), Vector2(-2, -2))
        occupancy(map_to_local(Vector2i(-2, 3)), Vector2(2, -2))
        erase_cell(Vector2i(-2, 3))
    if tick == 5:
        occupancy(map_to_local(Vector2i(-2, 3)), Vector2(-2, -2))
        surfaces()
    if tick >= 5:
        actor.velocity = Vector2(0, 120)
        actor.move_and_slide()
        reports.append([actor.is_on_floor(), actor.get_platform_velocity().x, actor.position.x])
