extends SceneTree
# Keep the original project stretch and camera settings. Capture the root
# texture (content area only), plus the actual logical viewport from Godot.
var pending := false
var draws := 0
var steps := 0

func _initialize():
    var scene = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(scene)
    current_scene = scene
    process_frame.connect(func():
        steps += 1
        pending = true)
    RenderingServer.frame_post_draw.connect(_drawn)

func _drawn():
    if not pending:
        return
    pending = false
    draws += 1
    if draws != 3:
        return
    var image = root.get_texture().get_image()
    var rect = root.get_visible_rect()
    var data = {"draws":draws,"steps":steps,"x":current_scene.get_node("Ball").position.x,"size":[root.size.x,root.size.y],"texture":[image.get_width(),image.get_height()],
        "viewport":[rect.size.x,rect.size.y],"mode":root.content_scale_mode,
        "aspect":root.content_scale_aspect,"scale":root.content_scale_stretch,
        "method":RenderingServer.get_current_rendering_method(),"driver":RenderingServer.get_current_rendering_driver_name()}
    if image.save_png("res://.godot/content.png") != OK:
        quit(1)
        return
    var file = FileAccess.open("res://.godot/window.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(data))
    file.close()
    quit()
