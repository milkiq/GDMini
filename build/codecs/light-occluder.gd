extends RefCounted

func accepts(v):
    return v is OccluderPolygon2D

func encode(reader,v,loc):
    var path = v.resource_path
    if v.resource_local_to_scene or v.get_script() != null or not path.begins_with("res://"):
        reader.problem(loc, "expected a shared, unscripted OccluderPolygon2D")
        return null
    if not reader.catalog.has(path):
        if not path.contains("::"):
            reader.identity(path)
        var coordinates=[]
        for p in v.polygon:
            coordinates.append([p.x,p.y])
        reader.catalog[path]={"kind":"OccluderPolygon2D","dependencies":[],"points":coordinates,
                              "closed":v.closed,"cull":v.cull_mode}
    return {"k":"OccluderPolygon2D","path":path}
