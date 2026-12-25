extends SceneTree
# Only the native oracle sees this helper. The exported project receives
# ordinary touch events and imports no tracer, state log or reference image.
func _initialize():
    call_deferred("capture")

func capture():
    var visual = "--visual" in OS.get_cmdline_user_args()
    var screen = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(screen)
    current_scene = screen
    var changing = screen.get_node("Changing")
    var bridge = screen.get_node("Bridge")
    var rows = []
    for stage in range(7):
        if stage > 0:
            for pressed in [true, false]:
                var e = InputEventScreenTouch.new()
                e.index = 1
                e.position = Vector2(280,160)
                e.pressed = pressed
                root.push_input(e,true)
        await process_frame
        await process_frame
        if visual:
            await RenderingServer.frame_post_draw
            var image = root.get_texture().get_image()
            if image.save_png("res://.godot/event-%d.png" % stage) != OK:
                quit(1)
                return
        rows.append({
            "taps":screen.taps, "shared":screen.shared.get_blend_mode(), "temporary":screen.runtime.blend_mode,
            "root":[screen.material == screen.shared,screen.use_parent_material],
            "changing":[changing.material == screen.runtime,changing.get_use_parent_material()],
            "bridge":[bridge.material == screen.runtime,bridge.use_parent_material],
            "identity":[screen.get_node("Explicit").material == screen.shared,
                screen.get_node("Second").material == screen.get_node("Override").material,
                screen.get_node("Second").material != screen.shared],
            "cast":[screen.downcast == screen.get_node("Inherit"),screen.wrong_class == null,screen.absent == null]
        })
    var result = {"rows":rows}
    if visual:
        result.method = RenderingServer.get_current_rendering_method()
        result.driver = RenderingServer.get_current_rendering_driver_name()
    var f = FileAccess.open("res://.godot/probe.json",FileAccess.WRITE)
    f.store_string(JSON.stringify(result))
    f.close()
    quit()
