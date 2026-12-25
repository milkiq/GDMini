@tool
extends EditorPlugin
# Author a current-format scene in a fresh project using the official engine's serializer.
func _enter_tree():
    call_deferred("_author")

func _author():
    while EditorInterface.get_resource_filesystem().is_scanning():
        await get_tree().process_frame
    var dial := Node2D.new()
    dial.name = "Dial"
    dial.set_script(load("res://control.gd"))
    dial.set("step_size", 3)
    var pointer := Polygon2D.new()
    pointer.name = "Pointer"
    pointer.polygon = PackedVector2Array([Vector2(0,-65),Vector2(8,6),Vector2(-8,6)])
    pointer.color = Color("58e4b7")
    pointer.position = Vector2(172,308)
    dial.add_child(pointer)
    pointer.owner = dial
    var packed := PackedScene.new()
    if packed.pack(dial) != OK:
        get_tree().quit(1)
        return
    var path := "res://dial.tscn"
    if ResourceSaver.save(packed, path) != OK:
        get_tree().quit(2)
        return
    dial.free()
    var uid = ResourceLoader.get_resource_uid(path)
    if uid == ResourceUID.INVALID_ID:
        push_error("Expected a Godot resource UID")
        get_tree().quit(3)
        return
    ProjectSettings.set_setting("application/run/main_scene", ResourceUID.id_to_text(uid))
    ProjectSettings.set_setting("editor_plugins/enabled", null)
    if ProjectSettings.save() != OK:
        get_tree().quit(4)
        return
    print("SAVED_BY_ENGINE ", ResourceUID.id_to_text(uid))
    get_tree().quit()
