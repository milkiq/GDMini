extends RefCounted
# Keep a shape's project identity. The normal resource catalog owns caching
# for both external shapes and shapes embedded in a packed scene.
func accepts(v) -> bool:
    return (v is PhysicsMaterial or v is CircleShape2D or v is CapsuleShape2D or v is SegmentShape2D or
        v is ConvexPolygonShape2D or v is ConcavePolygonShape2D or v is WorldBoundaryShape2D or v is SeparationRayShape2D)

# Match CollisionPolygon2D::_build_polygon and ConvexPolygonShape2D::_update_shape.
# Keep the original contour for get_polygon; primitive order is visible through
# KinematicCollision2D.get_collider_shape_index(), including disabled owners.
func property(reader, item, key, v, loc) -> bool:
    if item.type != "CollisionPolygon2D" or key != "polygon":
        return false
    if item.props.has(["build_mode",CollisionPolygon2D.BUILD_SEGMENTS]):
        if not v is PackedVector2Array or v.size() < 2:
            reader.problem(loc, "CollisionPolygon2D requires at least two segment endpoints")
            return true
        var chain = []
        for point in v:
            chain.append([point.x,point.y])
        item.props.append([key,{"k":"Data","v":{"points":chain,"pieces":[]}}])
        return true
    if not v is PackedVector2Array or v.size() < 3:
        reader.problem(loc, "CollisionPolygon2D requires a solid contour")
        return true
    var points = []
    var index = {}
    for point in v:
        if not point.is_finite() or index.has(point):
            reader.problem(loc, "invalid or duplicate CollisionPolygon2D point")
            return true
        index[point] = points.size()
        points.append([point.x, point.y])
    var pieces = []
    for piece in Geometry2D.decompose_polygon_in_convex(v):
        if Geometry2D.is_polygon_clockwise(piece):
            piece.reverse()
        var face = []
        for point in piece:
            if not index.has(point):
                reader.problem(loc, "unrecognized convex partition")
                return true
            face.append(index[point])
        pieces.append(face)
    if pieces.is_empty():
        reader.problem(loc, "failed to decompose CollisionPolygon2D")
        return true
    # A crossed outline may fail native partitioning, or may yield a stable
    # set of real convex shapes. Compare the actual physics-server primitives
    # instead of assuming every self-intersection is handled identically.
    var body = StaticBody2D.new()
    var shape = CollisionPolygon2D.new()
    shape.polygon = v
    body.add_child(shape)
    var native = []
    var rid = body.get_rid()
    for i in PhysicsServer2D.body_get_shape_count(rid):
        var face = []
        var baked = PhysicsServer2D.body_get_shape(rid, i)
        for point in PhysicsServer2D.shape_get_data(baked):
            face.append(index.get(point, -1))
        native.append(face)
    body.free()
    if native != pieces:
        reader.problem(loc, "collision partition differs from native server shapes")
        return true
    # The proof is checked at link time. The emitter serializes only data.v.
    item.props.append([key, {"k":"Data", "native":native, "v":{"points":points,"pieces":pieces}}])
    return true

func encode(reader, v, loc):
    var path = v.resource_path
    if v.resource_local_to_scene or v.get_script() != null or not path.begins_with("res://") or (not path.contains("::") and not path.ends_with(".tres")):
        reader.problem(loc, "expected a project-local .tres or embedded, shared, unscripted " + v.get_class())
        return null
    if not reader.catalog.has(path):
        if not path.contains("::"):
            reader.identity(path)
        var spec = {"kind":v.get_class(),"dependencies":[]}
        if v is PhysicsMaterial:
            spec.friction = v.friction
            spec.bounce = v.bounce
            spec.rough = v.rough
            spec.absorbent = v.absorbent
        elif v is SeparationRayShape2D:
            spec.length = v.length
            spec.slide_on_slope = v.slide_on_slope
        elif v is WorldBoundaryShape2D:
            spec.normal = [v.normal.x,v.normal.y]
            spec.distance = v.distance
        elif v is ConcavePolygonShape2D:
            spec.segments = []
            for p in v.segments:
                spec.segments.append([p.x,p.y])
        elif v is ConvexPolygonShape2D:
            spec.points = []
            for p in v.points:
                spec.points.append([p.x,p.y])
        elif v is SegmentShape2D:
            spec.a = [v.a.x,v.a.y]
            spec.b = [v.b.x,v.b.y]
        else:
            spec.radius = v.radius
            if v is CapsuleShape2D:
                spec.height = v.height
        reader.catalog[path] = spec
    return {"k":v.get_class(),"path":path}
