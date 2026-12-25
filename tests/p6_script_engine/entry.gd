extends Node2D

func probe():
    var owner_node = Engine.get_singleton("StatusProbe")
    var size_value := Vector2i(ProjectSettings.get_setting("display/window/size/viewport_width"),
        ProjectSettings.get_setting("display/window/size/viewport_height"))
    return [owner_node == StatusProbe, owner_node.registered, owner_node.before, Engine.physics_jitter_fix,
        size_value.x, size_value.y, ProjectSettings.get_setting("physics/common/physics_interpolation"),
        ProjectSettings.get_setting("physics/common/physics_jitter_fix")]

func stamp(caller):
    if is_instance_of(caller, ProbeStore):
        caller.bump()
        return caller.seen
    return -1

func check_calls():
    return [stamp(self),stamp(StatusProbe),stamp(Engine.get_singleton("StatusProbe"))]

func adjust(value: float):
    Engine.set_physics_jitter_fix(value)
    return Engine.get_physics_jitter_fix()

func version():
    var v = Engine.get_version_info()
    return [Engine.get_main_loop() == get_tree(),v.major,v.minor,v.patch,v.hex,v.build,v.hash,
        v.status,v.string,v.timestamp]

func inspect_defaults():
    var native: Node2D = Node2D.new()
    var rows: Array = []
    for item in native.get_property_list():
        rows.append([item.name,item.class_name,item.type,item.hint,item.hint_string,item.usage])
    native.free()
    return rows
