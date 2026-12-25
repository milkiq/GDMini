extends RefCounted
# The import runs in a disposable project under the pinned editor. Use its
# TileSet APIs and validated TileMapLayer decoder, never parse .tscn text.

func accepts(v) -> bool:
    return v is TileSet

func pair(v):
    return [v.x, v.y]

func collision_rect(points, layer):
    if points.size() != 4:
        return null
    var seen = {}
    var box = Rect2(points[0], Vector2.ZERO)
    for i in 4:
        var p = points[i]
        var next = points[(i + 1) % 4]
        if not p.is_finite() or seen.has(p) or (p.x != next.x and p.y != next.y):
            return null
        seen[p] = true
        box = box.expand(p)
    if not box.has_area():
        return null
    return [box.position.x, box.position.y, box.size.x, box.size.y, layer]

func alternative(reader, data, id, layers, loc):
    var result = {"id":id}
    if data.get_script() != null or data.material != null:
        reader.problem(loc, "scripted TileData or tile material")
    if data.flip_h or data.flip_v or data.transpose:
        result.flags = (4096 if data.flip_h else 0) | (8192 if data.flip_v else 0) | (16384 if data.transpose else 0)
    if data.texture_origin != Vector2i.ZERO:
        result.origin = pair(data.texture_origin)
    if data.modulate != Color.WHITE:
        var c = data.modulate
        result.color = [c.r, c.g, c.b, c.a]
    if data.z_index != 0:
        result.z = data.z_index
    var rects = []
    for layer in layers:
        if data.get_constant_linear_velocity(layer) != Vector2.ZERO or data.get_constant_angular_velocity(layer) != 0:
            reader.problem(loc, "moving tile collision surface")
        for i in data.get_collision_polygons_count(layer):
            var box = collision_rect(data.get_collision_polygon_points(layer,i),layer)
            if box == null or data.is_collision_polygon_one_way(layer,i):
                reader.problem(loc, "only two-way, axis-aligned rectangular tile collisions are supported")
            else:
                rects.append(box)
    if not rects.is_empty():
        result.rects = rects
    return result

func atlas(reader, owner, id, spec, loc):
    var source = owner.get_source(id)
    if not source is TileSetAtlasSource or source.get_script() != null or source.resource_local_to_scene:
        reader.problem(loc, "only static TileSetAtlasSource is supported")
        return
    var texture = reader.value(source.texture,loc + ".texture")
    if texture == null or texture.k != "Texture2D":
        reader.problem(loc, "TileSetAtlasSource requires a linked Texture2D")
        return
    if not spec.dependencies.has(texture.path):
        spec.dependencies.append(texture.path)
    var item = {"id":id, "texture":texture.path, "margins":pair(source.margins),
        "separation":pair(source.separation), "region":pair(source.texture_region_size),
        "padding":source.use_texture_padding, "tiles":[]}
    spec.sources.append(item)
    for i in source.get_tiles_count():
        var p = source.get_tile_id(i)
        var where = loc + " " + str(p)
        if source.get_tile_animation_frames_count(p) != 1:
            reader.problem(where, "animated tile")
            continue
        var tile = {"coords":pair(p), "span":pair(source.get_tile_size_in_atlas(p)), "alternatives":[]}
        item.tiles.append(tile)
        for j in source.get_alternative_tiles_count(p):
            var alt = source.get_alternative_tile_id(p,j)
            if owner.has_alternative_level_tile_proxy(id,p,alt) or owner.has_coords_level_tile_proxy(id,p):
                reader.problem(where, "TileSet tile proxies")
            var data = source.get_tile_data(p,alt)
            tile.alternatives.append(alternative(reader,data,alt,spec.physics.size(),where + "/" + str(alt)))

func encode(reader, v, loc):
    var path = v.resource_path
    if v.resource_local_to_scene or v.get_script() != null or not path.begins_with("res://") or (not path.contains("::") and not path.ends_with(".tres")):
        reader.problem(loc, "expected a project-local .tres or embedded, shared, unscripted TileSet")
        return null
    var ref = {"k":"TileSet", "path":path}
    if reader.catalog.has(path):
        return ref
    if not path.contains("::"):
        reader.identity(path)
    if v.tile_shape != TileSet.TILE_SHAPE_SQUARE:
        reader.problem(path, "only orthogonal square TileSet grids are supported")
    if v.get_occlusion_layers_count() or v.get_navigation_layers_count():
        reader.problem(path, "tile navigation or occlusion layers")
    var spec = {"kind":"TileSet", "size":pair(v.tile_size), "clip":v.uv_clipping,
        "physics":[], "sources":[], "dependencies":[]}
    reader.catalog[path] = spec
    for layer in v.get_physics_layers_count():
        if v.get_physics_layer_physics_material(layer) != null or v.get_physics_layer_collision_priority(layer) != 1.0:
            reader.problem(path, "tile physics material or nondefault collision priority")
        spec.physics.append([v.get_physics_layer_collision_layer(layer),v.get_physics_layer_collision_mask(layer)])
    for i in v.get_source_count():
        var id = v.get_source_id(i)
        if v.has_source_level_tile_proxy(id):
            reader.problem(path, "TileSet source proxies")
        atlas(reader,v,id,spec,path + " source " + str(id))
    spec.dependencies.sort()
    return ref

func property(reader, item, key, v, loc) -> bool:
    if item.type != "TileMapLayer" or key != "tile_map_data" or not v is PackedByteArray:
        return false
    # v0 stores a uint16 header followed by 12-byte cells. Reject unsupported
    # revisions before calling the native decoder, which otherwise logs errors.
    if not v.is_empty() and (v.size() < 2 or v.decode_u16(0) != 0 or (v.size() - 2) % 12 != 0):
        reader.problem(loc, "unsupported or truncated TileMapLayer data")
        return true
    var layer = TileMapLayer.new()
    layer.set_tile_map_data_from_array(v)
    var cells = layer.get_used_cells()
    if not v.is_empty() and cells.size() * 12 + 2 != v.size():
        reader.problem(loc, "duplicate or empty serialized tile")
    # Consecutive cells in storage order only. Sorting the map would change
    # get_used_cells() and therefore change gameplay code using its result.
    var runs = []
    var previous = []
    for p in cells:
        var uv = layer.get_cell_atlas_coords(p)
        var ids = [layer.get_cell_source_id(p),uv.x,uv.y,layer.get_cell_alternative_tile(p)]
        var tail = runs.size() - 7
        if tail >= 0 and previous == ids and p.y == runs[tail+1] and p.x == runs[tail] + runs[tail+2]:
            runs[tail+2] += 1
        else:
            runs.append_array([p.x,p.y,1])
            runs.append_array(ids)
            previous = ids
    layer.free()
    item.props.append([key,{"k":"Data", "v":{"runs":runs}}])
    return true
