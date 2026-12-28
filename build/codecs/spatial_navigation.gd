extends RefCounted

# Read the baked data through the same API for external resources, embedded
# meshes and binary scenes. Never parse or bake the project's scene tree.
func accepts(v) -> bool:
    return v.get_class() == "NavigationMesh"

func encode(reader, mesh, loc):
    var path = mesh.resource_path
    if mesh.resource_local_to_scene or not path.begins_with("res://"):
        reader.problem(loc, "expected a shared project NavigationMesh")
        return null
    var ref = {"k":"NavigationMesh","path":path}
    if reader.catalog.has(path):return ref
    reader.resources[path] = mesh
    if not path.contains("::"):reader.identity(path)
    var props = []
    reader.catalog[path] = {"kind":"NavigationMesh","dependencies":[],"props":props}
    var vertices = mesh.get_vertices()
    var points = []
    for p in vertices:
        if not p.is_finite():
            reader.problem(path,"nonfinite NavigationMesh vertex")
            return ref
        points.append_array([p.x,p.y,p.z])
    var faces = []
    for i in mesh.get_polygon_count():
        var indices = mesh.get_polygon(i)
        var at = path + "#polygon/" + str(i)
        if indices.size()<3:
            reader.problem(at,"NavigationMesh polygon requires at least three vertices")
            return ref
        for index in indices:
            if index<0 or index>=vertices.size():
                reader.problem(at,"NavigationMesh vertex index out of range")
                return ref
        var a = vertices[indices[0]]
        var normal = (vertices[indices[1]]-a).cross(vertices[indices[2]]-a).normalized()
        if normal.is_zero_approx():
            reader.problem(at,"degenerate NavigationMesh polygon")
            return ref
        for j in indices.size():
            a = vertices[indices[j]]
            var edge = vertices[indices[(j+1)%indices.size()]]-a
            var inward = normal.cross(edge).normalized()
            for index in indices:
                if inward.is_zero_approx() or inward.dot(vertices[index]-a)<-0.00001:
                    reader.problem(at,"expected a convex NavigationMesh polygon")
                    return ref
        faces.append(indices.size())
        faces.append_array(Array(indices))
    # Flat buffers keep large bakes compact without a Variant per vertex.
    if points:props.append(["gdmini_vertices",{"k":"PackedFloat32Array","v":points}])
    if faces:props.append(["gdmini_polygons",{"k":"PackedInt32Array","v":faces}])
    var defaults = ClassDB.instantiate("NavigationMesh")
    for prop in mesh.get_property_list():
        var key = prop.name
        if not (prop.usage & PROPERTY_USAGE_STORAGE) or key in ["script","vertices","polygons","resource_local_to_scene"]:
            continue
        var field = mesh.get(key)
        if field!=defaults.get(key):props.append([key,reader.value(field,path)])
    return ref
