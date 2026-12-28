extends RefCounted

# Godot stores the list as paths. Retain the project-local PackedScene edges
# so package planning sees exactly the same dependencies as the runtime.
func property(reader, item, key, value, loc) -> bool:
    if key != "_spawnable_scenes" or reader.effective_node_type(item, loc) != "MultiplayerSpawner":
        return false
    if not value is PackedStringArray or value.size() > 255:
        reader.problem(loc, "expected at most 255 spawnable PackedScenes")
        return true
    var scenes = []
    for entry in value:
        var path = reader.read_ref(entry, loc)
        if not reader.scenes.has(path):
            reader.problem(loc, "expected a project-local PackedScene for " + entry)
            return true
        scenes.append({"k":"PackedScene", "path":path})
    item.props.append(["gdmini_spawnables", {"k":"Array", "v":scenes}])
    return true

func accepts(v) -> bool:
    # Legacy Recorders can export local scenes without the multiplayer module.
    # Avoid resolving an optional native class when this codec is parsed.
    return v is Resource and v.is_class(&"SceneReplicationConfig")

func encode(reader, config, loc):
    var path = config.resource_path
    if config.resource_local_to_scene or config.get_script() != null or not path.begins_with("res://"):
        reader.problem(loc, "expected a shared project SceneReplicationConfig")
        return null
    if not reader.catalog.has(path):
        if not path.contains("::"):
            reader.identity(path)
        var rows = []
        for key in config.get_properties():
            rows.append([str(key), config.property_get_spawn(key), config.property_get_replication_mode(key)])
        reader.catalog[path] = {"kind":"SceneReplicationConfig", "dependencies":[], "replication":rows}
    return {"k":"SceneReplicationConfig", "path":path}
