extends RefCounted

func accepts(v):
    return v is NavigationMeshSourceGeometryData2D

func contours(outlines):
    var rows = []
    for outline in outlines:
        var row = []
        for point in outline:
            row.append([point.x,point.y])
        rows.append(row)
    return rows

func encode(reader,v,loc):
    var path = v.resource_path
    if v.resource_local_to_scene or v.get_script() != null or not path.begins_with("res://") or (not path.contains("::") and not path.ends_with(".tres")):
        reader.problem(loc,"expected a shared unscripted project NavigationMeshSourceGeometryData2D")
        return null
    if not reader.catalog.has(path):
        if not path.contains("::"):
            reader.identity(path)
        var projected = []
        for entry in v.get_projected_obstructions():
            projected.append({"vertices":Array(entry.vertices),"carve":entry.carve})
        reader.catalog[path]={"kind":"NavigationMeshSourceGeometryData2D","dependencies":[],
            "traversable":contours(v.get_traversable_outlines()),"obstructions":contours(v.get_obstruction_outlines()),
            "projected":projected}
    return {"k":"NavigationMeshSourceGeometryData2D","path":path}
