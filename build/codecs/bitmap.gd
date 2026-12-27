extends RefCounted

func accepts(v) -> bool:
    return v is BitMap

func encode(reader, mask, loc):
    var path = mask.resource_path
    if mask.resource_local_to_scene or mask.get_script() != null or not path.begins_with("res://") or (not path.contains("::") and not path.ends_with(".tres")):
        reader.problem(loc, "expected a shared project-local or embedded native BitMap")
        return null
    if not reader.catalog.has(path):
        if not path.contains("::"):
            reader.identity(path)
        var size = mask.get_size()
        reader.catalog[path] = {"kind":"BitMap", "dependencies":[], "width":size.x, "height":size.y,
            "bits":mask.get("data").data.hex_encode()}
    return {"k":"BitMap", "path":path}
