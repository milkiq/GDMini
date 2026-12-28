extends RefCounted

func accepts(v):
    return v is SkeletonModificationStack2D

func property(_reader,item,key,_value,_loc):
    return item.type == "Bone2D" and key == "editor_settings/show_bone_gizmo"

func encode(reader,v,loc):
    var path = v.resource_path
    if v.get_modification_count() != 0:
        reader.problem(loc,"SkeletonModificationStack2D supports only empty stacks for manual pose overrides")
        return null
    if v.resource_local_to_scene or v.get_script() != null or not path.begins_with("res://"):
        reader.problem(loc,"expected a shared, unscripted SkeletonModificationStack2D")
        return null
    if not reader.catalog.has(path):
        if not path.contains("::"):
            reader.identity(path)
        reader.catalog[path]={"kind":"SkeletonModificationStack2D","dependencies":[],
                              "enabled":v.enabled,"strength":v.strength}
    return {"k":"SkeletonModificationStack2D","path":path}
