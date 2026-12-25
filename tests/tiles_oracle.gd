extends SceneTree
# Run in a separate copy of the fixture using the stock editor. No expected
# geometry, matrices or atlas layout are shared with the JS implementation.
var board
var observations = {}
var changed_count = 0

func _initialize():
    board = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(board)
    current_scene = board
    _observe.call_deferred()

func pair(v):
    return [v.x, v.y]

func cells(items):
    var result = []
    for p in items:
        result.append([p.x, p.y, board.get_cell_source_id(p), board.get_cell_atlas_coords(p).x, board.get_cell_atlas_coords(p).y, board.get_cell_alternative_tile(p)])
    return result

func atlas_info():
    var result = []
    var tiles = board.tile_set
    for i in tiles.get_source_count():
        var id = tiles.get_source_id(i)
        var source = tiles.get_source(id)
        var entries = []
        for j in source.get_tiles_count():
            var uv = source.get_tile_id(j)
            var region = source.get_tile_texture_region(uv)
            var variants = []
            for k in source.get_alternative_tiles_count(uv):
                var alt = source.get_alternative_tile_id(uv,k)
                var data = source.get_tile_data(uv,alt)
                variants.append([alt,data.flip_h,data.flip_v,data.transpose,pair(data.texture_origin),data.z_index])
            entries.append([pair(uv),pair(source.get_tile_size_in_atlas(uv)),pair(region.position),pair(region.size),variants])
        result.append([id,pair(source.get_atlas_grid_size()),pair(source.get_tile_at_coords(Vector2i(2,0))),entries])
    return result

# Query physics at pixel centres to obtain the actual occupied rectangles.
# No collisions are inferred from a sprite's bounds or from a hardcoded flip.
func occupied():
    var rectangles = []
    var state = board.get_world_2d().direct_space_state
    var query = PhysicsPointQueryParameters2D.new()
    query.collision_mask = 8
    for col in 8:
        var points = []
        for x in range(12*col,12*col+12):
            for y in range(48,60):
                query.position = board.to_global(Vector2(x+0.5,y+0.5))
                if not state.intersect_point(query,1).is_empty():
                    points.append(Vector2i(x,y))
        if not points.is_empty():
            var area = Rect2i(points[0],Vector2i.ZERO)
            for p in points:
                area = area.expand(p)
            var size = area.size + Vector2i.ONE
            if points.size() != size.x * size.y:
                push_error("Expected rectangular tile occupancy")
            rectangles.append([area.position.x,area.position.y,size.x,size.y])
    return rectangles

func capture(label):
    await physics_frame
    await physics_frame
    await RenderingServer.frame_post_draw
    var im = root.get_texture().get_image()
    if im.save_png("res://.godot/" + label + ".png") != OK:
        quit(1)
        return
    var rect = board.get_used_rect()
    var bytes = board.get_tile_map_data_as_array()
    var values = {"used":cells(board.get_used_cells()),
        "filter":cells(board.get_used_cells_by_id(7,Vector2i(1,0))),
        "data":"" if bytes.is_empty() else Marshalls.raw_to_base64(bytes),
        "bounds":[rect.position.x,rect.position.y,rect.size.x,rect.size.y],
        "read":board.read_id(), "changes":changed_count,
        "physics":occupied(), "enabled":board.enabled}
    observations[label] = values

func _observe():
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var coords = []
    for x in [-24.0007,-24.0001,-12.1,-12.0,-0.01,-0.0005,-0.0001,0.0,0.5,11.999,11.9999,12.0,12.1,119.998,120.0]:
        var p = Vector2(x,-x)
        var c = board.cell_at(p)
        coords.append([pair(p),pair(c),pair(board.centre(c))])
    observations.coordinates = coords
    observations.atlas = atlas_info()
    board.changed.connect(func(): changed_count+=1)
    await capture("original")
    board.paint()
    await capture("painted")
    board.enabled = false
    await capture("hidden")
    board.enabled = true
    board.position += Vector2(-6, 4)
    board.rendering_quadrant_size = 3
    await capture("shifted")
    board.reset_board()
    await capture("reset")
    var out = FileAccess.open("res://.godot/observations.json",FileAccess.WRITE)
    out.store_string(JSON.stringify(observations))
    out.close()
    quit()
