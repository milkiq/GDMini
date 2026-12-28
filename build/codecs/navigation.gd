extends RefCounted

# Keep the serialized mesh and optional bake separate. Loading a resource does
# not imply that the game has requested a rebake or observed its signals.
var polygons = {}

func accepts(v) -> bool:
    return v is NavigationPolygon

func pairs(points):
    var data = []
    for p in points:
        data.append([p.x,p.y])
    return data

func mesh(poly):
    var faces = []
    for i in poly.get_polygon_count():
        faces.append(Array(poly.get_polygon(i)))
    return {"vertices":pairs(poly.get_vertices()),"faces":faces}

func encode(reader, v, loc):
    var path = v.resource_path
    if v.resource_local_to_scene or v.get_script() != null or not path.begins_with("res://") or (not path.contains("::") and not path.ends_with(".tres")):
        reader.problem(loc, "expected a shared unscripted project NavigationPolygon")
        return null
    if not reader.catalog.has(path):
        if not path.contains("::"):
            reader.identity(path)
        polygons[path] = v
        var outlines = []
        for i in v.get_outline_count():
            outlines.append(pairs(v.get_outline(i)))
        var cell = ProjectSettings.get_setting("navigation/2d/default_cell_size", 1.0)
        var scale = ProjectSettings.get_setting("navigation/2d/merge_rasterizer_cell_scale", 1.0)
        reader.catalog[path] = {"kind":"NavigationPolygon","dependencies":[],"mesh":mesh(v),
            "outlines":outlines,"raster":cell*scale,"cell":cell,"scale":scale,
            "polygonCell":v.cell_size,"radius":v.agent_radius,"border":v.border_size,
            "connect":ProjectSettings.get_setting("navigation/2d/use_edge_connections",true),
            "margin":ProjectSettings.get_setting("navigation/2d/default_edge_connection_margin",1.0)}
    return {"k":"NavigationPolygon","path":path}

# Build a script-free view of static sources. Never instantiate a PackedScene
# or attach game scripts to the importer's tree. Only restore geometry fields.
func source_node(kind):
    match kind:
        "StaticBody2D":return StaticBody2D.new()
        "CollisionPolygon2D":return CollisionPolygon2D.new()
        "CollisionShape2D":return CollisionShape2D.new()
        "Polygon2D":return Polygon2D.new()
        "Node":return Node.new()
    return Node2D.new()

func source_signature(node, poly, m, geometry):
    var data
    if node is CollisionPolygon2D or node is CollisionShape2D:
        var body = node.get_parent()
        if not body is StaticBody2D or node.disabled or (body.collision_layer & poly.parsed_collision_mask) == 0 or poly.parsed_geometry_type == NavigationPolygon.PARSED_GEOMETRY_MESH_INSTANCES:
            return null
        if node is CollisionPolygon2D:
            data = ["polygon", pairs(node.polygon)]
            for piece in Geometry2D.decompose_polygon_in_convex(node.polygon):
                geometry.add_obstruction_outline(m * piece)
        elif node.shape is RectangleShape2D:
            data = ["box", [node.shape.size.x,node.shape.size.y]]
            var h = node.shape.size * 0.5
            var corners = PackedVector2Array([-h,Vector2(h.x,-h.y),h,Vector2(-h.x,h.y),-h])
            geometry.add_obstruction_outline(m * corners)
        elif node.shape is CircleShape2D:
            data = ["circle",node.shape.radius]
            var contour = PackedVector2Array()
            var step = PackedFloat32Array([TAU / 12.0])[0]
            for i in 12:
                contour.append(Vector2.from_angle(PackedFloat32Array([i * step])[0]) * node.shape.radius)
            geometry.add_obstruction_outline(m * contour)
        elif node.shape is CapsuleShape2D:
            data = ["capsule",[node.shape.radius,node.shape.height]]
            var contour = PackedVector2Array()
            var half = node.shape.mid_height * 0.5
            # StaticBody2D::_navmesh_parse_source_geometry uses a 12-step
            # arc and duplicates the two joins at opposite spine ends.
            var step = PackedFloat32Array([TAU / 12.0])[0]
            for i in 12:
                var angle = PackedFloat32Array([i * step])[0]
                var edge = Vector2(sin(angle),-cos(angle)) * node.shape.radius
                var offset = Vector2(0,half if i > 3 and i <= 9 else -half)
                contour.append(edge + offset)
                if i == 3 or i == 9:
                    contour.append(edge - offset)
            geometry.add_obstruction_outline(m * contour)
        else:
            return null
    elif node is Polygon2D and poly.parsed_geometry_type != NavigationPolygon.PARSED_GEOMETRY_STATIC_COLLIDERS:
        data = ["mesh",pairs(node.polygon)]
        geometry.add_obstruction_outline(m * node.polygon)
    else:
        return null
    data.append([m.x.x,m.x.y,m.y.x,m.y.y,m.origin.x,m.origin.y])
    return data

# Match the scene linker's order. A PackedScene instance contributes its
# complete hierarchy before the outer SceneState applies local overrides.
# Retain the original typed geometry values, never load arbitrary scripts on
# the temporary nodes or add them to the running editor's scene tree.
func source_rows(reader,path,root_path,prefix,rows,active):
    if active.has(path) or not reader.resources.has(path):
        return "recursive or missing navigation source scene"
    var state = reader.resources[path].get_state()
    for i in state.get_node_count():
        var local = str(state.get_node_path(i))
        var key = root_path + local.trim_prefix(".")
        if not key.begins_with(prefix + "/") and not (prefix + "/").begins_with(key + "/"):
            continue
        var instance = state.get_node_instance(i)
        if instance != null:
            var problem = source_rows(reader,instance.resource_path,key,prefix,rows,active + [path])
            if not problem.is_empty():
                return problem
        if key == prefix or not key.begins_with(prefix + "/"):
            continue
        var kind = str(state.get_node_type(i))
        if not kind.is_empty() and instance == null:
            if rows.has(key):
                return "duplicate navigation source node " + key
            rows[key] = {"kind":kind,"fields":[]}
        if not rows.has(key):
            return "unresolved navigation source node " + key
        for j in state.get_node_property_count(i):
            var field = str(state.get_node_property_name(i,j))
            if field in ["position","scale","rotation","skew","transform","top_level","collision_layer",
                         "tile_set","shape","polygon","disabled","build_mode"]:
                rows[key].fields.append([field,state.get_node_property_value(i,j)])
    return ""

func collect_sources(node,poly,transforms,sources,geometry):
    # Godot visits every shape of a StaticBody2D before its descendants.
    var group = node.get_children() if node is StaticBody2D else [node] if node is Polygon2D else []
    for child in group:
        if node is StaticBody2D and not (child is CollisionPolygon2D or child is CollisionShape2D):
            continue
        var signature = source_signature(child,poly,transforms[child],geometry)
        if signature != null:
            sources.append(signature)
    for child in node.get_children():
        collect_sources(child,poly,transforms,sources,geometry)

func add_sources(reader, path, prefix, parent, poly, sources, geometry):
    var rows = {}
    var issue = source_rows(reader,path,".",prefix,rows,[])
    if not issue.is_empty():
        return issue
    var by_path = {}
    by_path[prefix] = parent
    var transforms = {}
    transforms[parent] = Transform2D.IDENTITY
    for key in rows:
        var owner = by_path.get(key.left(key.rfind("/")))
        if owner == null:
            return "missing navigation source parent " + key
        var kind = rows[key].kind
        if kind in ["NavigationObstacle2D","MeshInstance2D","MultiMeshInstance2D"]:
            return "unsupported navigation source " + kind
        var node = source_node(kind)
        by_path[key] = node
        owner.add_child(node)
        var tiles = null
        for pair in rows[key].fields:
            var field = pair[0]
            var value = pair[1]
            if field == "tile_set" and kind in ["TileMapLayer","TileMap"]:
                tiles = value
            if field in ["position","scale","rotation","skew","transform","top_level"] and node is Node2D:
                node.set(field,value)
            elif node is StaticBody2D and field == "collision_layer":
                node.collision_layer = value
            elif node is CollisionShape2D and field == "shape":
                if value != null and (not (value is CircleShape2D or value is RectangleShape2D or value is CapsuleShape2D or value is SegmentShape2D) or value.get_script() != null):
                    return "unsupported collision shape"
                node.shape = value
            elif node is CollisionPolygon2D and field in ["polygon","disabled","build_mode"]:
                node.set(field,value)
            elif node is CollisionShape2D and field == "disabled":
                node.disabled = value
            elif node is Polygon2D and field == "polygon":
                node.polygon = value
        if tiles != null and (tiles.get_navigation_layers_count() or tiles.get_physics_layers_count()):
            return "tile navigation or collision source"
        transforms[node] = (Transform2D.IDENTITY if node.top_level else transforms[owner]) * node.transform if node is Node2D else Transform2D.IDENTITY
    collect_sources(parent,poly,transforms,sources,geometry)
    return ""

func finish_read(reader):
    if polygons.is_empty() or not reader.problems.is_empty():
        return
    for path in reader.scenes:
        for item in reader.scenes[path].nodes:
            if item.type != "NavigationRegion2D":
                continue
            for prop in item.props:
                if prop[0] != "navigation_polygon" or prop[1] == null:
                    continue
                var key = prop[1].path
                var entry = reader.catalog[key]
                var poly = polygons[key].duplicate()
                if entry.has("bake") or entry.has("bakeError"):
                    entry.erase("bake")
                    entry.bakeError = "shared navigation polygon with multiple source roots"
                    continue
                if poly.source_geometry_mode != NavigationPolygon.SOURCE_GEOMETRY_ROOT_NODE_CHILDREN:
                    entry.bakeError = "group-based navigation source"
                    continue
                var view = Node2D.new()
                var sources = []
                var geometry = NavigationMeshSourceGeometryData2D.new()
                var problem = add_sources(reader, path, item.path, view, poly, sources, geometry)
                if problem.is_empty():
                    NavigationServer2D.bake_from_source_geometry_data(poly,geometry)
                    entry.bake = {"mesh":mesh(poly),"sources":sources,"mask":poly.parsed_collision_mask,
                        "geometry":poly.parsed_geometry_type}
                else:
                    entry.bakeError = problem
                view.free()
