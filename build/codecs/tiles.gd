extends RefCounted
# The import runs in a disposable project under the pinned editor. Use its
# TileSet APIs and validated TileMapLayer decoder, never parse .tscn text.

func accepts(v) -> bool:
    return v is TileSet or v is TileMapPattern or v is TileSetScenesCollectionSource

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

func outline(reader, points, layer, margin, loc):
    if points.size() < 3:
        reader.problem(loc, "invalid tile contour")
        return null
    var indices = {}
    var result = {"layer":layer, "points":[]}
    var area = 0.0
    for i in points.size():
        var p = points[i]
        if not p.is_finite() or indices.has(p):
            reader.problem(loc, "invalid tile contour")
            return null
        area += p.cross(points[(i + 1) % points.size()])
        indices[p] = i
        result.points.append(pair(p))
    if area == 0:
        reader.problem(loc, "degenerate tile contour")
        return null
    if margin != 1.0:
        result.margin = margin
    if collision_rect(points,layer) != null:
        return result
    result.pieces = []
    for face in Geometry2D.decompose_polygon_in_convex(points):
        if Geometry2D.is_polygon_clockwise(face):
            face.reverse()
        var part = []
        for p in face:
            if not indices.has(p):
                reader.problem(loc, "unexpected tile partition vertex")
                return null
            part.append(indices[p])
        result.pieces.append(part)
    if result.pieces.is_empty():
        reader.problem(loc, "invalid tile decomposition")
        return null
    return result

func custom_value(reader, value, loc, depth = 0):
    if depth > 32:
        reader.problem(loc, "custom tile data too deeply nested")
        return null
    match typeof(value):
        TYPE_NIL, TYPE_BOOL, TYPE_INT, TYPE_FLOAT, TYPE_STRING:
            return value
        TYPE_STRING_NAME, TYPE_NODE_PATH:
            return str(value)
        TYPE_VECTOR2, TYPE_VECTOR2I:
            return [typeof(value),pair(value)]
        TYPE_RECT2, TYPE_RECT2I:
            return [typeof(value),[value.position.x,value.position.y,value.size.x,value.size.y]]
        TYPE_COLOR:
            return [TYPE_COLOR,[value.r,value.g,value.b,value.a]]
        TYPE_ARRAY:
            var items = []
            for item in value:
                items.append(custom_value(reader,item,loc,depth + 1))
            return [TYPE_ARRAY,items]
        TYPE_DICTIONARY:
            var items = []
            for key in value:
                if not typeof(key) in [TYPE_BOOL,TYPE_INT,TYPE_STRING,TYPE_STRING_NAME]:
                    reader.problem(loc, "unsupported custom tile dictionary key")
                    return null
                items.append([custom_value(reader,key,loc,depth + 1),custom_value(reader,value[key],loc,depth + 1)])
            return [TYPE_DICTIONARY,items]
    reader.problem(loc, "unsupported custom tile value: " + type_string(typeof(value)))
    return null

func alternative(reader, data, id, spec, loc):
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
    if data.y_sort_origin != 0:
        result.y = data.y_sort_origin
    if data.probability != 1.0:
        result.probability = data.probability
    if data.terrain_set >= 0:
        result.terrainSet = data.terrain_set
        result.terrain = data.terrain
        result.peers = []
        for bit in 16:
            if data.is_valid_terrain_peering_bit(bit):
                result.peers.append([bit,data.get_terrain_peering_bit(bit)])
    if spec.has("custom"):
        result.custom = []
        for layer in spec.custom.size():
            result.custom.append(custom_value(reader,data.get_custom_data_by_layer_id(layer),loc))
    var rects = []
    var outlines = []
    var motion = []
    for layer in spec.physics.size():
        var linear = data.get_constant_linear_velocity(layer)
        var angular = data.get_constant_angular_velocity(layer)
        if linear != Vector2.ZERO or angular != 0:
            motion.append([layer,linear.x,linear.y,angular])
        for i in data.get_collision_polygons_count(layer):
            var points = data.get_collision_polygon_points(layer,i)
            var poly = outline(reader,points,layer,data.get_collision_polygon_one_way_margin(layer,i),loc)
            if poly != null:
                if data.is_collision_polygon_one_way(layer,i):
                    poly.oneWay = true
                outlines.append(poly)
            var box = collision_rect(points,layer)
            if box != null:
                rects.append(box)
    if not rects.is_empty():
        result.rects = rects
    if not outlines.is_empty():
        result.outlines = outlines
    if not motion.is_empty():
        result.motion = motion
    return result

func atlas(reader, owner, id, spec, loc):
    var source = owner.get_source(id)
    if source is TileSetScenesCollectionSource:
        var ref = encode(reader,source,loc)
        if ref == null:
            return
        if not spec.dependencies.has(ref.path):
            spec.dependencies.append(ref.path)
        spec.sources.append({"id":id,"collection":ref.path})
        for i in source.get_scene_tiles_count():
            var tile = source.get_scene_tile_id(i)
            if owner.has_alternative_level_tile_proxy(id,Vector2i.ZERO,tile) or owner.has_coords_level_tile_proxy(id,Vector2i.ZERO):
                reader.problem(loc, "TileSet scene tile proxies")
        return
    if not source is TileSetAtlasSource or source.get_script() != null or source.resource_local_to_scene:
        reader.problem(loc, "expected a shared TileSetAtlasSource")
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
        var count = source.get_tile_animation_frames_count(p)
        if source.get_tile_animation_mode(p) != TileSetAtlasSource.TILE_ANIMATION_MODE_DEFAULT:
            reader.problem(where, "random-start animated tile")
            continue
        var tile = {"coords":pair(p), "span":pair(source.get_tile_size_in_atlas(p)), "alternatives":[],
            "next":source.get_next_alternative_tile_id(p)}
        var columns = source.get_tile_animation_columns(p)
        var spacing = source.get_tile_animation_separation(p)
        var speed = source.get_tile_animation_speed(p)
        if count > 1 or columns != 0 or spacing != Vector2i.ZERO or speed != 1.0 or source.get_tile_animation_frame_duration(p,0) != 1.0:
            tile.animation = {"columns":columns, "separation":pair(spacing), "speed":speed, "durations":[]}
            for frame in count:
                tile.animation.durations.append(source.get_tile_animation_frame_duration(p,frame))
        item.tiles.append(tile)
        for j in source.get_alternative_tiles_count(p):
            var alt = source.get_alternative_tile_id(p,j)
            if owner.has_alternative_level_tile_proxy(id,p,alt) or owner.has_coords_level_tile_proxy(id,p):
                reader.problem(where, "TileSet tile proxies")
            var data = source.get_tile_data(p,alt)
            tile.alternatives.append(alternative(reader,data,alt,spec,where + "/" + str(alt)))

func encode(reader, v, loc):
    var path = v.resource_path
    if v.resource_local_to_scene or v.get_script() != null or not path.begins_with("res://") or (not path.contains("::") and not path.ends_with(".tres")):
        reader.problem(loc, "expected a project-local .tres or embedded, shared, unscripted tile resource")
        return null
    var ref = {"k":v.get_class(), "path":path}
    if reader.catalog.has(path):
        return ref
    if not path.contains("::"):
        reader.identity(path)
    if v is TileSetScenesCollectionSource:
        var pool = {"kind":"TileSetScenesCollectionSource","next":v.get_next_scene_tile_id(),"scenes":[],"dependencies":[]}
        reader.catalog[path] = pool
        for index in v.get_scene_tiles_count():
            var id = v.get_scene_tile_id(index)
            var scene = v.get_scene_tile_scene(id)
            var key = null
            if scene != null:
                reader.read_scene(scene)
                key = scene.resource_path
                if not pool.dependencies.has(key):
                    pool.dependencies.append(key)
            pool.scenes.append({"id":id,"scene":key,"placeholder":v.get_scene_tile_display_placeholder(id)})
        pool.dependencies.sort()
        return ref
    if v is TileMapPattern:
        var cells = []
        for p in v.get_used_cells():
            var uv = v.get_cell_atlas_coords(p)
            cells.append_array([p.x,p.y,v.get_cell_source_id(p),uv.x,uv.y,v.get_cell_alternative_tile(p)])
        reader.catalog[path] = {"kind":"TileMapPattern","size":pair(v.get_size()),"cells":cells,"dependencies":[]}
        return ref
    if v.tile_shape != TileSet.TILE_SHAPE_SQUARE:
        reader.problem(path, "only orthogonal square TileSet grids are supported")
    if v.get_occlusion_layers_count() or v.get_navigation_layers_count():
        reader.problem(path, "tile navigation or occlusion layers")
    var spec = {"kind":"TileSet", "size":pair(v.tile_size), "clip":v.uv_clipping,
        "layout":v.tile_layout,"axis":v.tile_offset_axis,"next":v.get_next_source_id(),
        "physics":[], "sources":[], "dependencies":[]}
    reader.catalog[path] = spec
    if v.get_custom_data_layers_count():
        spec.custom = []
        for layer in v.get_custom_data_layers_count():
            var type = v.get_custom_data_layer_type(layer)
            if not type in [TYPE_NIL,TYPE_BOOL,TYPE_INT,TYPE_FLOAT,TYPE_STRING,TYPE_STRING_NAME,TYPE_NODE_PATH,
                TYPE_VECTOR2,TYPE_VECTOR2I,TYPE_RECT2,TYPE_RECT2I,TYPE_COLOR,TYPE_ARRAY,TYPE_DICTIONARY]:
                reader.problem(path, "unsupported custom tile type: " + type_string(type))
            spec.custom.append([v.get_custom_data_layer_name(layer),type])
    if v.get_terrain_sets_count():
        spec.terrains = []
        for index in v.get_terrain_sets_count():
            var terrain = {"mode":v.get_terrain_set_mode(index),"items":[]}
            for item in v.get_terrains_count(index):
                var color = v.get_terrain_color(index,item)
                terrain.items.append({"name":v.get_terrain_name(index,item),"color":[color.r,color.g,color.b,color.a]})
            spec.terrains.append(terrain)
    if v.get_patterns_count():
        spec.patterns = []
        for index in v.get_patterns_count():
            var pattern = encode(reader,v.get_pattern(index),path)
            if pattern != null:
                spec.patterns.append(pattern.path)
                if not pattern.path in spec.dependencies:
                    spec.dependencies.append(pattern.path)
    var priorities = []
    var custom_priority = false
    for layer in v.get_physics_layers_count():
        if v.get_physics_layer_physics_material(layer) != null:
            reader.problem(path, "tile physics material")
        var priority = v.get_physics_layer_collision_priority(layer)
        priorities.append(priority)
        custom_priority = custom_priority or priority != 1.0
        spec.physics.append([v.get_physics_layer_collision_layer(layer),v.get_physics_layer_collision_mask(layer)])
    if custom_priority:
        spec.priorities = priorities
    for i in v.get_source_count():
        var id = v.get_source_id(i)
        if v.has_source_level_tile_proxy(id):
            reader.problem(path, "TileSet source proxies")
        atlas(reader,v,id,spec,path + " source " + str(id))
    spec.dependencies.sort()
    return ref

func property(reader, item, key, v, loc) -> bool:
    if key.begins_with("layer_") and key.ends_with("/tile_data") and reader.effective_node_type(item,loc) == "TileMap":
        # TileMap format 2 has the same 12-byte records as TileMapLayer v0,
        # without its header. The linker checks the node's format separately.
        if not v is PackedInt32Array or v.size() % 3 != 0:
            reader.problem(loc+"."+key, "expected TileMap format 2 PackedInt32Array triples")
            return true
        var bytes = PackedByteArray([0, 0])
        bytes.append_array(v.to_byte_array())
        v = bytes
    elif item.type != "TileMapLayer" or key != "tile_map_data" or not v is PackedByteArray:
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
